import { BadRequestException, ConflictException, Inject, Injectable, InternalServerErrorException, NotFoundException, Optional } from "@nestjs/common";
import { and, asc, eq, eventoAuditorias, eventoCheckins, eventoIngressos, eventoInventarioAssentos, eventoLocais, eventoMapas, eventoOperacoesAdministrativas, eventoPedidos, eventoPoliticas, eventoSessoes, eventoTiposIngresso, eventos, inArray, ne, sql, type Database } from "@essencia/db";
import { tipoIngressoAdminSchema } from "@essencia/shared/schemas";
import type { TipoIngressoAdminInput, AtualizarEventoInput, AtualizarLocalEventoInput, CriarEventoInput, CriarSessaoInput, CriarRascunhoInput, EventoListQuery, LocalEventoInput } from "@essencia/shared/schemas";
import type { ClassificacaoEtaria, EventoActor, EventoResumo, PublicEventCard, PublicEventDetail, PublicEventSession, PublicMap } from "@essencia/shared/types";
import { DatabaseService } from "../../common/database/database.service";
import { RASTER_IMAGE_MIME_TYPES, StorageService } from "../../common/storage/storage.service";
import { EventosRulesService } from "./eventos-rules.service";
import { MapasService } from "./mapas/mapas.service";
import { CachePublicoEventos } from "./cache-publico-eventos";
import { montarAssentosDaSessao, montarLayoutPublico } from "./montar-mapa-sessao";

type LinhaSessaoPublica = {
  session: typeof eventoSessoes.$inferSelect;
  location: typeof eventoLocais.$inferSelect | null;
  disponivel: boolean;
};
type LinhaEventoPublico = LinhaSessaoPublica & { event: typeof eventos.$inferSelect };

type DbTransaction = Parameters<Database["transaction"]>[0] extends (tx: infer T) => unknown ? T : never;

function ehMeiaEntrada(nome: string | null | undefined): boolean {
  return (nome ?? "").normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().includes("meia");
}

export function assertSchoolScope(actor: EventoActor, schoolId: string) {
  if (actor.role === "master") return;
  if (!actor.schoolId || actor.schoolId !== schoolId) throw new BadRequestException({ code: "FORBIDDEN", message: "Acesso negado" });
}

@Injectable()
export class EventosService {
  private readonly mapasPublicos = new CachePublicoEventos<PublicMap>();
  constructor(private readonly database: DatabaseService, private readonly rules: EventosRulesService, @Optional() @Inject(StorageService) private readonly storage: StorageService | undefined, @Optional() @Inject(MapasService) private readonly mapas: MapasService | undefined) {}
  private get db(): Database { return this.database.db; }
  private normalizeSlug(slug: string) { return slug.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  private resumo(event: typeof eventos.$inferSelect): EventoResumo { return { id: event.id, schoolId: event.schoolId, slug: event.slug, title: event.title, status: event.status as EventoResumo["status"], publishedAt: event.publishedAt, plannedPublicationAt: event.plannedPublicationAt }; }
  private assertSchoolScope(actor: EventoActor, schoolId: string) {
    assertSchoolScope(actor, schoolId);
  }
  private salesAvailability(session: { salesStartsAt: Date | null; salesEndsAt: Date | null }, now = new Date()): "available" | "unavailable" {
    if (session.salesStartsAt && now < session.salesStartsAt) return "unavailable";
    if (session.salesEndsAt && now >= session.salesEndsAt) return "unavailable";
    return "available";
  }
  /** "sold_out" só quando não há lugar livre; com lugar livre fora da janela de vendas, "unavailable". */
  private disponibilidadeSessao(row: { session: { salesStartsAt: Date | null; salesEndsAt: Date | null }; disponivel: boolean }, now: Date): PublicEventSession["availability"] {
    return row.disponivel ? this.salesAvailability(row.session, now) : "sold_out";
  }

  private async audit(eventId: string, actor: EventoActor | undefined, action: "CRIADO" | "ATUALIZADO" | "PUBLICADO" | "PAUSADO" | "CANCELADO", resourceType: string, resourceId: string, metadata?: unknown, db: Database = this.db) {
    if (!actor?.userId || typeof (db as any).insert !== "function") return;
    await db.insert(eventoAuditorias).values({ eventId, actorId: actor.userId, actorRole: actor.role, action, resourceType, resourceId, metadata: metadata ?? null });
  }

  async criarRascunho(input: CriarRascunhoInput, actor: EventoActor): Promise<EventoResumo> {
    if (!actor.schoolId && actor.role !== "master") throw new BadRequestException({ code: "FORBIDDEN", message: "Escola obrigatória" });
    const schoolId = actor.schoolId;
    if (!schoolId) throw new BadRequestException({ code: "SCHOOL_REQUIRED", message: "Informe a escola na sessão" });
    const base = this.normalizeSlug(input.title) || "evento";
    let slug = base;
    for (let suffix = 2; ; suffix += 1) {
      const [existing] = await this.db.select({ id: eventos.id }).from(eventos).where(and(eq(eventos.schoolId, schoolId), eq(eventos.slug, slug))).limit(1);
      if (!existing) break;
      slug = `${base}-${suffix}`;
    }
    const [event] = await this.db.insert(eventos).values({ schoolId, title: input.title.trim(), slug, status: "RASCUNHO", description: null, summary: null, cancellationPolicy: null, contactEmail: null, publishedAt: null, plannedPublicationAt: null }).returning();
    if (!event) throw new BadRequestException({ code: "EVENT_CREATE_FAILED", message: "Não foi possível criar o evento" });
    await this.audit(event.id, actor, "CRIADO", "evento", event.id);
    return this.resumo(event);
  }

  async criarEvento(input: CriarEventoInput, actor: EventoActor): Promise<EventoResumo> {
    this.assertSchoolScope(actor, input.schoolId);
    const slug = this.normalizeSlug(input.slug);
    const { publishImmediately, sessions, ticketTypes, policies, ...eventInput } = input;
    let event: typeof eventos.$inferSelect | undefined;
    try {
      [event] = await this.db.insert(eventos).values({ ...eventInput, slug, status: "RASCUNHO", publishedAt: null, plannedPublicationAt: input.plannedPublicationAt ?? null, defaultLocationId: input.defaultLocationId ?? null, defaultMapId: null }).returning();
      if (!event) throw new BadRequestException({ code: "EVENT_CREATE_FAILED", message: "Não foi possível criar o evento" });
      for (const session of sessions) await this.criarSessao(event.id, session, actor, false);
      for (const ticket of ticketTypes) await this.db.insert(eventoTiposIngresso).values({ eventId: event.id, name: ticket.name, lugaresPorPacote: ticket.lugaresPorPacote ?? 1, description: ticket.description ?? null, priceCents: ticket.priceCents, eligibility: ticket.eligibility ?? null, maxPerOrder: ticket.maxPerOrder ?? null, salesLot: ticket.salesLot ?? null, rules: ticket.rules ?? null });
      for (const policy of policies) await this.upsertPolitica(event.id, policy, actor);
      await this.audit(event.id, actor, "CRIADO", "evento", event.id);
    } catch (error) {
      if (event?.id && typeof (this.db as any).delete === "function") await this.db.delete(eventos).where(eq(eventos.id, event.id));
      throw error;
    }
    if (publishImmediately) {
      try {
        await this.rules.validarPublicacao(event.id);
        const [published] = await this.db.update(eventos).set({ status: "PUBLICADO", publishedAt: new Date(), updatedAt: new Date() }).where(eq(eventos.id, event.id)).returning();
        await this.db.update(eventoSessoes).set({ status: "PUBLICADA", updatedAt: new Date() }).where(and(eq(eventoSessoes.eventId, event.id), eq(eventoSessoes.status, "RASCUNHO")));
        await this.audit(event.id, actor, "PUBLICADO", "evento", event.id);
        return this.resumo(published ?? event);
      } catch (error) {
        if (typeof (this.db as any).delete === "function") await this.db.delete(eventos).where(eq(eventos.id, event.id));
        throw error;
      }
    }
    return this.resumo(event);
  }

  async atualizarEvento(id: string, input: AtualizarEventoInput, actor: EventoActor, expectedUpdatedAt?: Date): Promise<EventoResumo> {
    const [existing] = await this.db.select().from(eventos).where(eq(eventos.id, id));
    if (!existing) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, existing.schoolId);
    const { publishImmediately, updatedAt, expectedUpdatedAt: inputExpectedUpdatedAt, sessions: _sessions, ticketTypes: _ticketTypes, policies: _policies, ...updateInput } = input;
    const expected = expectedUpdatedAt ?? inputExpectedUpdatedAt ?? updatedAt;
    if (expected && existing.updatedAt && existing.updatedAt.getTime() !== expected.getTime()) throw new ConflictException({ code: "VERSION_CONFLICT", message: "O evento foi alterado por outra pessoa", current: this.resumo(existing) });
    if (_sessions !== undefined || _ticketTypes !== undefined || _policies !== undefined) throw new BadRequestException({ code: "EVENT_UPDATE_FIELDS_UNSUPPORTED", message: "Atualize sessões, ingressos e políticas pelas rotas próprias" });
    const normalizedSlug = input.slug ? this.normalizeSlug(input.slug) : undefined;
    if (input.slug !== undefined && existing.status === "PUBLICADO") throw new BadRequestException({ code: "EVENT_SLUG_IMMUTABLE", message: "O slug de um evento publicado não pode ser alterado" });
    if (normalizedSlug && normalizedSlug !== existing.slug) {
      const [slugOwner] = await this.db.select({ id: eventos.id }).from(eventos).where(and(eq(eventos.schoolId, existing.schoolId), eq(eventos.slug, normalizedSlug), ne(eventos.id, id))).limit(1);
      if (slugOwner) throw new ConflictException({ code: "SLUG_ALREADY_EXISTS", message: "Este slug já está em uso nesta escola" });
    }
    // Só venda trava a edição: cortesias (ativas ou canceladas) não bloqueiam.
    const [sales] = await this.db.select({ id: eventoPedidos.id }).from(eventoPedidos).where(and(eq(eventoPedidos.eventId, id), eq(eventoPedidos.origin, "VENDA"))).limit(1);
    if (sales) throw new BadRequestException({ code: "EVENT_HAS_SALES", message: "O evento possui vendas; crie uma nova versão antes de alterar sua configuração" });
    const titleSuggestion = input.title ? this.normalizeSlug(input.title) : undefined;
    const manualSlug = existing.slug !== this.normalizeSlug(existing.title);
    const nextSlug = normalizedSlug ?? (input.title && !manualSlug ? titleSuggestion : undefined);
    const nextUpdatedAt = new Date();
    const versionFilter = expected ? and(eq(eventos.id, id), eq(eventos.updatedAt, expected)) : eq(eventos.id, id);
    const [updated] = await this.db.update(eventos).set({ ...updateInput, slug: nextSlug, updatedAt: nextUpdatedAt }).where(versionFilter).returning();
    if (!updated) {
      if (expected) throw new ConflictException({ code: "VERSION_CONFLICT", message: "O evento foi alterado por outra pessoa", current: this.resumo(existing) });
      throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    }
    const nextValues = { ...updateInput, ...(nextSlug ? { slug: nextSlug } : {}) } as Record<string, unknown>;
    const previousValues = Object.fromEntries(Object.keys(nextValues).map((key) => [key, (existing as Record<string, unknown>)[key]]));
    await this.audit(id, actor, "ATUALIZADO", "evento", id, { etapa: "informacoes", version: existing.updatedAt?.toISOString(), previous: previousValues, next: nextValues });
    if (publishImmediately) return this.publicar(id, actor);
    const result = this.resumo(updated);
    if (input.title && !normalizedSlug && manualSlug && titleSuggestion && titleSuggestion !== existing.slug) result.slugSuggestion = titleSuggestion;
    return result;
  }

  async atualizarImagem(eventId: string, arquivo: { buffer: Buffer; filename: string; mimetype: string }, actor: EventoActor, expectedUpdatedAt?: Date) {
    const [existing] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!existing) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, existing.schoolId);
    if (expectedUpdatedAt && existing.updatedAt && existing.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new ConflictException({ code: "VERSION_CONFLICT", message: "O evento foi alterado por outra pessoa", current: this.resumo(existing) });
    if (!this.storage) throw new BadRequestException({ code: "STORAGE_UNAVAILABLE", message: "Armazenamento de imagens indisponível" });

    let uploaded: { url: string; key: string; name: string };
    try {
      uploaded = await this.storage.uploadBuffer(arquivo.buffer, arquivo.filename, arquivo.mimetype, `eventos/${eventId}/imagem`, RASTER_IMAGE_MIME_TYPES);
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new InternalServerErrorException({ code: "UPLOAD_FAILED", message: "Não foi possível armazenar a imagem" });
    }
    const updatedAt = new Date();
    let updated: typeof eventos.$inferSelect | undefined;
    try {
      const versionFilter = expectedUpdatedAt ? and(eq(eventos.id, eventId), eq(eventos.updatedAt, expectedUpdatedAt)) : eq(eventos.id, eventId);
      [updated] = await this.db.update(eventos).set({ imageUrl: uploaded.url, updatedAt }).where(versionFilter).returning();
      if (!updated) throw new NotFoundException({ code: expectedUpdatedAt ? "VERSION_CONFLICT" : "EVENT_NOT_FOUND", message: expectedUpdatedAt ? "O evento foi alterado por outra pessoa" : "Evento não encontrado" });
    } catch (error) {
      await this.storage.deletePublicUrl(uploaded.url);
      throw error;
    }
    if (existing.imageUrl) await this.storage.deletePublicUrl(existing.imageUrl);
    await this.audit(eventId, actor, "ATUALIZADO", "imagem", eventId, { etapa: "informacoes", previousImageUrl: existing.imageUrl, imageUrl: uploaded.url });
    return { imageUrl: updated.imageUrl, updatedAt: updated.updatedAt };
  }

  async listarAdmin(query: EventoListQuery = {}, actor?: EventoActor) {
    if (!actor) throw new BadRequestException({ code: "FORBIDDEN", message: "Usuário administrativo obrigatório" });
    const filters = query.status ? [eq(eventos.status, query.status)] : [];
    if (actor.role !== "master") {
      if (!actor.schoolId) throw new BadRequestException({ code: "FORBIDDEN", message: "Escola obrigatória" });
      filters.push(eq(eventos.schoolId, actor.schoolId));
    }
    const rows = await this.db.select().from(eventos).where(filters.length ? and(...filters) : undefined);
    const search = query.search?.trim().toLowerCase();
    return rows.filter((row: any) => !search || row.title.toLowerCase().includes(search) || row.slug.includes(search)).map((row: any) => this.resumo(row));
  }

  async detalheAdmin(eventId: string, actor: EventoActor) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    return event;
  }

  async criarSessao(eventId: string, input: CriarSessaoInput, actor?: EventoActor, audit = true) {
    const run = async (db: any) => {
      const query = db.select().from(eventos).where(eq(eventos.id, eventId));
      const [event] = await (typeof query.for === "function" ? query.for("update") : query);
      if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
      if (actor) this.assertSchoolScope(actor, event.schoolId);
      await this.validarReferenciasSessao(eventId, event, input, db);
      if (input.status === "PUBLICADA") throw new BadRequestException({ code: "SESSION_PUBLICATION_REQUIRES_INVENTORY", message: "Publique a sessão pelo fluxo de publicação após inicializar o inventário" });
      const [session] = await db.insert(eventoSessoes).values({ eventId, startsAt: input.startsAt, endsAt: input.endsAt, capacity: input.capacity, locationId: input.locationId === undefined ? event.defaultLocationId : input.locationId, mapId: event.defaultMapId ?? null, salesStartsAt: input.salesStartsAt ?? null, salesEndsAt: input.salesEndsAt ?? null, status: input.status ?? "RASCUNHO" }).returning();
      if (audit && session) await this.audit(eventId, actor, "ATUALIZADO", "sessao", session.id, undefined, db);
      return session;
    };
    return typeof (this.db as any).transaction === "function" ? (this.db as any).transaction(run) : run(this.db);
  }

  async atualizarSessao(eventId: string, sessionId: string, input: Partial<CriarSessaoInput>, actor?: EventoActor) {
    const run = async (db: any) => {
    const eventQuery = db.select().from(eventos).where(eq(eventos.id, eventId));
    const [event] = await (typeof eventQuery.for === "function" ? eventQuery.for("update") : eventQuery);
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    if (actor) this.assertSchoolScope(actor, event.schoolId);
    const sessionQuery = db.select().from(eventoSessoes).where(and(eq(eventoSessoes.id, sessionId), eq(eventoSessoes.eventId, eventId)));
    const [session] = await (typeof sessionQuery.for === "function" ? sessionQuery.for("update") : sessionQuery);
    if (!session) throw new NotFoundException({ code: "SESSION_NOT_FOUND", message: "Sessão não encontrada" });
    await this.validarReferenciasSessao(eventId, event, input, db);
    // Só venda trava a edição: cortesias (ativas ou canceladas) não bloqueiam.
    const [sale] = await db.select({ id: eventoPedidos.id }).from(eventoPedidos).where(and(eq(eventoPedidos.sessionId, sessionId), eq(eventoPedidos.origin, "VENDA"))).limit(1);
    if (sale) throw new BadRequestException({ code: "EVENT_HAS_SALES", message: "A sessão possui vendas e não pode ser alterada" });
    if (input.status === "PUBLICADA") throw new BadRequestException({ code: "SESSION_PUBLICATION_REQUIRES_INVENTORY", message: "Publique a sessão pelo fluxo de publicação após inicializar o inventário" });
    const [updated] = await db.update(eventoSessoes).set({ ...input, updatedAt: new Date() }).where(eq(eventoSessoes.id, sessionId)).returning();
    if (updated) await this.audit(eventId, actor, "ATUALIZADO", "sessao", sessionId, undefined, db);
    return updated;
    };
    return typeof (this.db as any).transaction === "function" ? (this.db as any).transaction(run) : run(this.db);
  }

  async removerSessao(eventId: string, sessionId: string, actor: EventoActor) {
    return this.db.transaction(async (tx: DbTransaction) => {
      const [event] = await tx.select().from(eventos).where(eq(eventos.id, eventId));
      if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
      this.assertSchoolScope(actor, event.schoolId);

      // O lock impede uma inserção concorrente com FK de passar entre as
      // guardas de dependência e a exclusão da sessão.
      const [session] = await tx.select().from(eventoSessoes).where(and(eq(eventoSessoes.id, sessionId), eq(eventoSessoes.eventId, eventId))).for("update");
      if (!session) throw new NotFoundException({ code: "SESSION_NOT_FOUND", message: "Sessão não encontrada" });

      const [sale] = await tx.select({ id: eventoPedidos.id }).from(eventoPedidos).where(eq(eventoPedidos.sessionId, sessionId)).limit(1);
      if (sale) throw new BadRequestException({ code: "EVENT_HAS_SALES", message: "A sessão possui vendas e não pode ser removida" });

      const operationalDependencies = [eventoInventarioAssentos, eventoOperacoesAdministrativas, eventoIngressos, eventoCheckins];
      for (const table of operationalDependencies) {
        const [dependency] = await tx.select({ id: table.id }).from(table).where(eq(table.sessionId, sessionId)).limit(1);
        if (dependency) throw new BadRequestException({ code: "SESSION_HAS_DEPENDENCIES", message: "A sessão possui dados operacionais e não pode ser removida" });
      }

      await tx.delete(eventoSessoes).where(and(eq(eventoSessoes.id, sessionId), eq(eventoSessoes.eventId, eventId)));
      await this.audit(eventId, actor, "ATUALIZADO", "sessao", sessionId, { operacao: "REMOVIDA" }, tx);
      return { id: sessionId };
    });
  }

  private async validarReferenciasSessao(eventId: string, event: typeof eventos.$inferSelect, input: Partial<CriarSessaoInput>, db: any = this.db) {
    const locationId = input.locationId === undefined ? event.defaultLocationId : input.locationId;
    if (locationId) {
      const [location] = await db.select().from(eventoLocais).where(eq(eventoLocais.id, locationId));
      if (!location || location.schoolId !== event.schoolId) throw new BadRequestException({ code: "SESSION_LOCATION_INVALID", message: "O local informado não pertence à escola do evento" });
    }
  }

  private disponibilidadePublica() {
    // EXISTS pode parar no primeiro lugar disponível e usa o índice da sessão.
    return sql<boolean>`exists (select 1 from ${eventoInventarioAssentos}
      where ${eventoInventarioAssentos.sessionId} = ${eventoSessoes.id}
      and ${eventoInventarioAssentos.status} in ('DISPONIVEL', 'LIBERADO'))`;
  }

  async listarPublicados(now: Date, slug?: string): Promise<PublicEventCard[]> {
    const rows: LinhaEventoPublico[] = await this.db.select({ event: eventos, session: eventoSessoes, location: eventoLocais, disponivel: this.disponibilidadePublica() })
      .from(eventos)
      .innerJoin(eventoSessoes, and(eq(eventoSessoes.eventId, eventos.id), eq(eventoSessoes.status, "PUBLICADA")))
      .leftJoin(eventoLocais, eq(eventoLocais.id, eventoSessoes.locationId))
      .where(and(eq(eventos.status, "PUBLICADO"), slug ? eq(eventos.slug, slug) : undefined))
      .orderBy(asc(eventoSessoes.startsAt));
    const publicados = rows.filter((row) => !row.event.publishedAt || row.event.publishedAt <= now);
    if (!publicados.length) return [];
    const tipos = await this.db.select().from(eventoTiposIngresso).where(and(
      inArray(eventoTiposIngresso.eventId, [...new Set(publicados.map((row) => row.event.id))]),
      eq(eventoTiposIngresso.active, true), eq(eventoTiposIngresso.internal, false),
    ));
    const menorPrecoPadrao = new Map<string, number>();
    const menorPrecoQualquer = new Map<string, number>();
    for (const tipo of tipos) {
      if ((tipo.lugaresPorPacote ?? 1) !== 1) continue;
      menorPrecoQualquer.set(tipo.eventId, Math.min(menorPrecoQualquer.get(tipo.eventId) ?? tipo.priceCents, tipo.priceCents));
      if (!ehMeiaEntrada(tipo.name)) menorPrecoPadrao.set(tipo.eventId, Math.min(menorPrecoPadrao.get(tipo.eventId) ?? tipo.priceCents, tipo.priceCents));
    }
    const byId = new Map<string, PublicEventCard>();
    for (const row of publicados) {
      const prior = byId.get(row.event.id);
      const estado = this.disponibilidadeSessao(row, now);
      byId.set(row.event.id, {
        id: row.event.id, slug: row.event.slug, title: row.event.title, summary: row.event.summary, imageUrl: row.event.imageUrl, category: row.event.category,
        startsAt: prior?.startsAt ?? row.session.startsAt, locationName: prior?.locationName ?? row.location?.name ?? null,
        fromPriceCents: menorPrecoPadrao.get(row.event.id) ?? menorPrecoQualquer.get(row.event.id) ?? null,
        availability: [prior?.availability, estado].includes("available") ? "available" : [prior?.availability, estado].includes("unavailable") ? "unavailable" : "sold_out",
      });
    }
    return [...byId.values()].sort((a, b) => (a.startsAt?.getTime() ?? 0) - (b.startsAt?.getTime() ?? 0));
  }

  async getPublicBySlug(slug: string, now = new Date()): Promise<PublicEventDetail> {
    const card = (await this.listarPublicados(now, this.normalizeSlug(slug))).find((item) => item.slug === this.normalizeSlug(slug));
    if (!card) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, card.id));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    return { ...card, description: event.description, contactEmail: event.contactEmail, contactPhone: event.contactPhone, cancellationPolicy: event.cancellationPolicy };
  }

  async listarSessoesPublicas(slug: string, now = new Date()): Promise<PublicEventSession[]> {
    const detail = await this.getPublicBySlug(slug, now);
    const ticketTypes = await this.db.select().from(eventoTiposIngresso).where(and(eq(eventoTiposIngresso.eventId, detail.id), eq(eventoTiposIngresso.active, true), eq(eventoTiposIngresso.internal, false))).orderBy(asc(eventoTiposIngresso.name));
    const publicTicketTypes = ticketTypes.map((ticket: typeof eventoTiposIngresso.$inferSelect) => ({ id: ticket.id, name: ticket.name, lugaresPorPacote: ticket.lugaresPorPacote ?? 1, description: ticket.description, priceCents: ticket.priceCents, maxPerOrder: ticket.maxPerOrder, eligibility: ticket.eligibility }));
    const rows: LinhaSessaoPublica[] = await this.db.select({ session: eventoSessoes, location: eventoLocais, disponivel: this.disponibilidadePublica() })
      .from(eventoSessoes).leftJoin(eventoLocais, eq(eventoLocais.id, eventoSessoes.locationId))
      .where(and(eq(eventoSessoes.eventId, detail.id), eq(eventoSessoes.status, "PUBLICADA"))).orderBy(asc(eventoSessoes.startsAt));
    return rows.map((row) => ({
      id: row.session.id, startsAt: row.session.startsAt, endsAt: row.session.endsAt, status: "PUBLICADA", capacity: row.session.capacity, mapId: row.session.mapId,
      salesStartsAt: row.session.salesStartsAt, salesEndsAt: row.session.salesEndsAt,
      location: row.location ? { name: row.location.name, address: row.location.address, room: row.location.room, instructions: row.location.instructions, accessibility: row.location.accessibility } : null,
      availability: this.disponibilidadeSessao(row, now),
      ticketTypes: publicTicketTypes, offers: [],
    }));
  }

  async getPublicMap(sessionId: string): Promise<PublicMap> {
    return this.mapasPublicos.obter(sessionId, () => this.carregarMapaPublico(sessionId));
  }

  private async carregarMapaPublico(sessionId: string): Promise<PublicMap> {
    const [session] = await this.db.select().from(eventoSessoes).where(eq(eventoSessoes.id, sessionId));
    if (!session || session.status !== "PUBLICADA" || !session.mapId) throw new NotFoundException({ code: "SESSION_NOT_FOUND", message: "Sessão não encontrada" });
    const [parentEvent] = await this.db.select().from(eventos).where(eq(eventos.id, session.eventId));
    if (!parentEvent || parentEvent.status !== "PUBLICADO") throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    const [map] = await this.db.select().from(eventoMapas).where(eq(eventoMapas.id, session.mapId));
    if (!map || map.status !== "CONFIRMADO") throw new NotFoundException({ code: "MAP_NOT_CONFIRMED", message: "Mapa não disponível" });
    const assentos = await montarAssentosDaSessao(this.db, sessionId, session.mapId);
    // Campos internos do inventário não fazem parte da resposta pública.
    const seats: PublicMap["seats"] = assentos.map(({ inventorySeatId: _inventorySeatId, inventoryStatus: _inventoryStatus, ...assento }) => assento);
    return { sessionId, mapId: session.mapId, seats, layout: montarLayoutPublico(map.layout, new Set(seats.map((seat) => seat.rowLabel))) };
  }

  async publicar(id: string, actor?: EventoActor) {
    const [existing] = await this.db.select().from(eventos).where(eq(eventos.id, id));
    if (!existing) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    if (actor) this.assertSchoolScope(actor, existing.schoolId);
    await this.rules.validarPublicacao(id);
    const sessoes = await this.db.select().from(eventoSessoes).where(eq(eventoSessoes.eventId, id));
    if (sessoes.some((sessao: any) => sessao.mapId !== existing.defaultMapId)) {
      throw new BadRequestException({ code: "SESSION_MAP_MISMATCH", message: "A sessão precisa usar exatamente o mapa do evento" });
    }
    const [event] = await this.db.update(eventos).set({ status: "PUBLICADO", publishedAt: new Date(), updatedAt: new Date() }).where(eq(eventos.id, id)).returning();
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    await this.db.update(eventoSessoes).set({ status: "PUBLICADA", updatedAt: new Date() }).where(and(eq(eventoSessoes.eventId, id), eq(eventoSessoes.status, "RASCUNHO")));
    await this.audit(id, actor, "PUBLICADO", "evento", id);
    return this.resumo(event);
  }

  async alterarStatus(id: string, status: "PAUSADO" | "CANCELADO", actor?: EventoActor) { const [existing] = await this.db.select().from(eventos).where(eq(eventos.id, id)); if (!existing) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" }); if (actor) this.assertSchoolScope(actor, existing.schoolId); const [event] = await this.db.update(eventos).set({ status, updatedAt: new Date() }).where(eq(eventos.id, id)).returning(); if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" }); await this.audit(id, actor, status === "PAUSADO" ? "PAUSADO" : "CANCELADO", "evento", id); return this.resumo(event); }
  async listarInventario(eventId: string, actor: EventoActor) { const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId)); if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" }); this.assertSchoolScope(actor, event.schoolId); return this.db.select({ session: eventoSessoes, inventory: eventoInventarioAssentos }).from(eventoSessoes).innerJoin(eventoInventarioAssentos, eq(eventoInventarioAssentos.sessionId, eventoSessoes.id)).where(eq(eventoSessoes.eventId, eventId)); }

  async listarSessoesAdmin(eventId: string, actor: EventoActor) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    return this.db.select().from(eventoSessoes).where(eq(eventoSessoes.eventId, eventId)).orderBy(asc(eventoSessoes.startsAt));
  }

  async listarOpcoesSessoes(eventId: string, actor: EventoActor) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);

    const locations = await this.db.select().from(eventoLocais).where(eq(eventoLocais.schoolId, event.schoolId));
    const maps = await this.db.select().from(eventoMapas).where(and(eq(eventoMapas.eventId, eventId), eq(eventoMapas.status, "CONFIRMADO")));
    const locationOptions: Array<{ id: string; name: string; address: string; room: string | null }> = locations.filter((location: any) => location.schoolId === event.schoolId).map((location: any) => ({ id: location.id, name: location.name, address: location.address, room: location.room ?? null }));
    const mapOptions: Array<{ id: string; version: number; status: "CONFIRMADO"; originalFileName: string | null }> = maps.filter((map: any) => map.eventId === eventId && map.status === "CONFIRMADO").map((map: any) => ({ id: map.id, version: map.version, status: "CONFIRMADO" as const, originalFileName: map.originalFileName ?? null }));

    return {
      defaultLocation: locationOptions.find((location) => location.id === event.defaultLocationId) ?? null,
      locations: locationOptions,
      defaultMap: mapOptions.find((map) => map.id === event.defaultMapId) ?? null,
      maps: mapOptions,
    };
  }

  async listarLocais(eventId: string, actor: EventoActor) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    const locations = await this.db.select().from(eventoLocais).where(eq(eventoLocais.schoolId, event.schoolId));
    return {
      items: locations
        .filter((location: any) => location.schoolId === event.schoolId)
        .map((location: any) => ({
          id: location.id,
          name: location.name,
          address: location.address,
          room: location.room ?? null,
          instructions: location.instructions ?? null,
          accessibility: location.accessibility ?? null,
          isDefault: location.id === event.defaultLocationId,
        })),
      defaultLocationId: event.defaultLocationId ?? null,
      updatedAt: event.updatedAt,
    };
  }

  async criarLocal(eventId: string, input: LocalEventoInput, actor: EventoActor) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    const transaction = (this.db as any).transaction;
    const run = async (db: any) => {
      const now = new Date();
      const [location] = await db.insert(eventoLocais).values({
        schoolId: event.schoolId,
        name: input.name.trim(),
        address: input.address.trim(),
        room: input.room?.trim() || null,
        instructions: input.instructions?.trim() || null,
        accessibility: input.accessibility?.trim() || null,
      }).returning();
      if (!location) throw new BadRequestException({ code: "LOCATION_CREATE_FAILED", message: "Não foi possível criar o local" });
      const [updatedEvent] = await db.update(eventos).set({ updatedAt: now }).where(eq(eventos.id, eventId)).returning();
      if (!updatedEvent) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
      await this.audit(eventId, actor, "CRIADO", "local", location.id, { etapa: "local", next: { name: location.name, address: location.address } }, db);
      return location;
    };
    return typeof transaction === "function" ? transaction.call(this.db, run) : run(this.db);
  }

  async atualizarLocal(eventId: string, locationId: string, input: Omit<AtualizarLocalEventoInput, "expectedUpdatedAt">, actor: EventoActor, expectedUpdatedAt?: Date) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    if (expectedUpdatedAt && event.updatedAt && event.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new ConflictException({ code: "VERSION_CONFLICT", message: "O evento foi alterado por outra pessoa", current: this.resumo(event) });
    const transaction = (this.db as any).transaction;
    const run = async (db: any) => {
      const [location] = await db.select().from(eventoLocais).where(eq(eventoLocais.id, locationId));
      if (!location) throw new NotFoundException({ code: "LOCATION_NOT_FOUND", message: "Local não encontrado" });
      if (location.schoolId !== event.schoolId) throw new BadRequestException({ code: "LOCATION_SCHOOL_MISMATCH", message: "O local informado não pertence à escola do evento" });
      const now = new Date();
      const nextValues = {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.address !== undefined ? { address: input.address.trim() } : {}),
        ...(input.room !== undefined ? { room: input.room?.trim() || null } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions?.trim() || null } : {}),
        ...(input.accessibility !== undefined ? { accessibility: input.accessibility?.trim() || null } : {}),
        updatedAt: now,
      };
      const [updatedLocation] = await db.update(eventoLocais).set(nextValues).where(and(eq(eventoLocais.id, locationId), eq(eventoLocais.schoolId, event.schoolId))).returning();
      if (!updatedLocation) throw new NotFoundException({ code: "LOCATION_NOT_FOUND", message: "Local não encontrado" });
      const versionFilter = expectedUpdatedAt ? and(eq(eventos.id, eventId), eq(eventos.updatedAt, expectedUpdatedAt)) : eq(eventos.id, eventId);
      const [updatedEvent] = await db.update(eventos).set({ updatedAt: now }).where(versionFilter).returning();
      if (!updatedEvent) throw new ConflictException({ code: expectedUpdatedAt ? "VERSION_CONFLICT" : "EVENT_NOT_FOUND", message: expectedUpdatedAt ? "O evento foi alterado por outra pessoa" : "Evento não encontrado", current: this.resumo(event) });
      await this.audit(eventId, actor, "ATUALIZADO", "local", locationId, { etapa: "local", previous: { name: location.name, address: location.address }, next: nextValues }, db);
      return updatedLocation;
    };
    return typeof transaction === "function" ? transaction.call(this.db, run) : run(this.db);
  }

  /** A classificação só informa o público: pode mudar com o evento publicado e com vendas, como a imagem. */
  async atualizarClassificacaoEtaria(eventId: string, classificacaoEtaria: ClassificacaoEtaria | null, actor: EventoActor, expectedUpdatedAt?: Date) {
    const [existing] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!existing) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, existing.schoolId);
    if (expectedUpdatedAt && existing.updatedAt && existing.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new ConflictException({ code: "VERSION_CONFLICT", message: "O evento foi alterado por outra pessoa", current: this.resumo(existing) });
    const versionFilter = expectedUpdatedAt ? and(eq(eventos.id, eventId), eq(eventos.updatedAt, expectedUpdatedAt)) : eq(eventos.id, eventId);
    const [updated] = await this.db.update(eventos).set({ classificacaoEtaria, updatedAt: new Date() }).where(versionFilter).returning();
    if (!updated) throw new ConflictException({ code: expectedUpdatedAt ? "VERSION_CONFLICT" : "EVENT_NOT_FOUND", message: expectedUpdatedAt ? "O evento foi alterado por outra pessoa" : "Evento não encontrado", current: this.resumo(existing) });
    await this.audit(eventId, actor, "ATUALIZADO", "classificacao_etaria", eventId, { etapa: "informacoes", previous: existing.classificacaoEtaria ?? null, next: classificacaoEtaria });
    return { classificacaoEtaria: updated.classificacaoEtaria ?? null, updatedAt: updated.updatedAt };
  }

  async atualizarLocalPadrao(eventId: string, locationId: string | null, actor: EventoActor, expectedUpdatedAt?: Date) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    if (expectedUpdatedAt && event.updatedAt && event.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new ConflictException({ code: "VERSION_CONFLICT", message: "O evento foi alterado por outra pessoa", current: this.resumo(event) });
    const transaction = (this.db as any).transaction;
    const run = async (db: any) => {
      if (locationId) {
        const [location] = await db.select().from(eventoLocais).where(eq(eventoLocais.id, locationId));
        if (!location) throw new NotFoundException({ code: "LOCATION_NOT_FOUND", message: "Local não encontrado" });
        if (location.schoolId !== event.schoolId) throw new BadRequestException({ code: "LOCATION_SCHOOL_MISMATCH", message: "O local informado não pertence à escola do evento" });
      }
      const now = new Date();
      const versionFilter = expectedUpdatedAt ? and(eq(eventos.id, eventId), eq(eventos.updatedAt, expectedUpdatedAt)) : eq(eventos.id, eventId);
      const [updated] = await db.update(eventos).set({ defaultLocationId: locationId, updatedAt: now }).where(versionFilter).returning();
      if (!updated) throw new ConflictException({ code: expectedUpdatedAt ? "VERSION_CONFLICT" : "EVENT_NOT_FOUND", message: expectedUpdatedAt ? "O evento foi alterado por outra pessoa" : "Evento não encontrado", current: this.resumo(event) });
      await this.audit(eventId, actor, "ATUALIZADO", "local_padrao", eventId, { etapa: "local", previousLocationId: event.defaultLocationId, nextLocationId: locationId }, db);
      return updated;
    };
    const updated = (typeof transaction === "function" ? await transaction.call(this.db, run) : await run(this.db)) as typeof eventos.$inferSelect;
    return { ...this.resumo(updated), defaultLocationId: updated.defaultLocationId ?? null };
  }

  async listarIngressosAdmin(eventId: string, actor: EventoActor) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    return this.db.select().from(eventoTiposIngresso).where(and(eq(eventoTiposIngresso.eventId, eventId), eq(eventoTiposIngresso.active, true), eq(eventoTiposIngresso.internal, false))).orderBy(asc(eventoTiposIngresso.name));
  }

  async atualizarIngressos(eventId: string, inputs: Array<TipoIngressoAdminInput>, actor: EventoActor) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    if (inputs.some((input) => !tipoIngressoAdminSchema.omit({ id: true }).safeParse(input).success || !input.name?.trim() || !Number.isInteger(input.priceCents) || input.priceCents < 0 || (input.maxPerOrder != null && (!Number.isInteger(input.maxPerOrder) || input.maxPerOrder <= 0)))) throw new BadRequestException({ code: "INVALID_TICKET", message: "Ingresso inválido" });
    const current = await this.db.select().from(eventoTiposIngresso).where(and(eq(eventoTiposIngresso.eventId, eventId), eq(eventoTiposIngresso.active, true), eq(eventoTiposIngresso.internal, false)));
    const kept = new Set<string>();
    const result = [];
    for (const input of inputs) {
      if (input.id && current.some((ticket: any) => ticket.id === input.id)) {
        const [updated] = await this.db.update(eventoTiposIngresso).set({ ...(input.lugaresPorPacote === undefined ? {} : { lugaresPorPacote: input.lugaresPorPacote }), name: input.name.trim(), description: input.description ?? null, priceCents: input.priceCents, eligibility: input.eligibility ?? null, salesLot: input.salesLot ?? null, rules: input.rules ?? null, maxPerOrder: input.maxPerOrder ?? null, version: (current.find((ticket: any) => ticket.id === input.id)?.version ?? 1) + 1, updatedAt: new Date() }).where(and(eq(eventoTiposIngresso.id, input.id), eq(eventoTiposIngresso.eventId, eventId))).returning();
        if (updated) result.push(updated); kept.add(input.id);
      } else {
        const [created] = await this.db.insert(eventoTiposIngresso).values({ eventId, lugaresPorPacote: input.lugaresPorPacote ?? 1, name: input.name.trim(), description: input.description ?? null, priceCents: input.priceCents, eligibility: input.eligibility ?? null, salesLot: input.salesLot ?? null, rules: input.rules ?? null, maxPerOrder: input.maxPerOrder ?? null }).returning();
        if (created) result.push(created);
      }
    }
    for (const ticket of current as any[]) if (!kept.has(ticket.id) && !inputs.some((input) => input.id === ticket.id)) await this.db.update(eventoTiposIngresso).set({ active: false, updatedAt: new Date() }).where(eq(eventoTiposIngresso.id, ticket.id));
    await this.audit(eventId, actor, "ATUALIZADO", "ingresso", eventId);
    return result;
  }

  async removerIngresso(eventId: string, ticketId: string, actor: EventoActor) {
    const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    this.assertSchoolScope(actor, event.schoolId);
    const [ticket] = await this.db.update(eventoTiposIngresso)
      .set({ active: false, updatedAt: new Date() })
      .where(and(eq(eventoTiposIngresso.id, ticketId), eq(eventoTiposIngresso.eventId, eventId), eq(eventoTiposIngresso.active, true), eq(eventoTiposIngresso.internal, false), eq(eventoTiposIngresso.internal, false)))
      .returning();
    if (!ticket) throw new NotFoundException({ code: "TICKET_NOT_FOUND", message: "Ingresso não encontrado" });
    await this.audit(eventId, actor, "ATUALIZADO", "ingresso", ticketId, { active: false });
    return { id: ticket.id };
  }

  async listarPoliticas(eventId: string, actor?: EventoActor) { const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId)); if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" }); if (actor) this.assertSchoolScope(actor, event.schoolId); return this.db.select().from(eventoPoliticas).where(and(eq(eventoPoliticas.eventId, eventId), eq(eventoPoliticas.active, true))); }
  private async upsertPolitica(eventId: string, input: { type: "PRIVACIDADE" | "COMPRA" | "CANCELAMENTO_REEMBOLSO" | "ACESSIBILIDADE" | "CONTATO"; content: string; version?: number }, actor: EventoActor) {
    const current: any[] = await this.db.select().from(eventoPoliticas).where(eq(eventoPoliticas.eventId, eventId));
    const nextVersion = input.version ?? Math.max(0, ...current.filter((p: any) => p.type === input.type).map((p: any) => p.version)) + 1;
    await this.db.update(eventoPoliticas).set({ active: false }).where(and(eq(eventoPoliticas.eventId, eventId), eq(eventoPoliticas.type, input.type), eq(eventoPoliticas.active, true)));
    const [created] = await this.db.insert(eventoPoliticas).values({ eventId, type: input.type, content: input.content, version: nextVersion, active: true, effectiveAt: new Date(), createdBy: actor.userId }).returning();
    return created;
  }
  async atualizarPoliticas(eventId: string, inputs: { type: "PRIVACIDADE" | "COMPRA" | "CANCELAMENTO_REEMBOLSO" | "ACESSIBILIDADE" | "CONTATO"; content: string; version?: number }[], actor: EventoActor) { const [event] = await this.db.select().from(eventos).where(eq(eventos.id, eventId)); if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" }); this.assertSchoolScope(actor, event.schoolId); const created = []; for (const input of inputs) created.push(await this.upsertPolitica(eventId, input, actor)); await this.audit(eventId, actor, "ATUALIZADO", "politica", eventId); return created; }
}
