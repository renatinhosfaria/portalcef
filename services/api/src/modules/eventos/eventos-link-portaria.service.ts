import { GoneException, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, eventoLinksPortaria, eventoSessoes, eventos, inArray, isNull, sql, users, type Database } from "@essencia/db";
import type { EventoActor, LinkPortaria, RespostaLinkPortaria } from "@essencia/shared/types";
import { DatabaseService } from "../../common/database/database.service";
import { STATUS_SESSAO_CHECKIN } from "./checkin-regras";
import { assertSchoolScope } from "./eventos.service";
import { gerarCodigoPortaria, lerCodigoPortaria } from "./link-portaria";

type DbTransaction = Parameters<Database["transaction"]>[0] extends (tx: infer T) => unknown ? T : never;

/** O link vale até esse tempo depois do fim da última sessão aceita no check-in. */
export const HORAS_VALIDADE_APOS_SESSAO = 6;
const MS_POR_HORA = 60 * 60 * 1000;

const linkInvalido = () => new NotFoundException({ code: "LINK_PORTARIA_INVALIDO", message: "Link inválido" });
const linkEncerrado = () => new GoneException({ code: "LINK_PORTARIA_ENCERRADO", message: "Este link não funciona mais" });

/**
 * Link avulso da portaria: gerar, ver, desativar (painel) e resolver o código (portaria, sem login).
 * A validade é calculada a cada uso a partir das sessões, então acompanha uma sessão remarcada.
 */
@Injectable()
export class EventosLinkPortariaService {
  constructor(private readonly database: DatabaseService) {}

  private get db(): Database {
    return this.database.db;
  }

  /** Link ativo do evento, vencido ou não. */
  async atual(eventId: string, actor: EventoActor): Promise<RespostaLinkPortaria> {
    const db = this.db;
    await this.carregarEvento(db, eventId, actor);
    return { link: await this.montarLinkAtivo(db, eventId) };
  }

  /** Desativa o link ativo e cria um novo. A trava no evento serializa dois "Gerar" simultâneos. */
  async gerar(eventId: string, actor: EventoActor): Promise<RespostaLinkPortaria> {
    await this.carregarEvento(this.db, eventId, actor);
    return this.db.transaction(async (tx: DbTransaction) => {
      await this.travarEEncerrarAtivo(tx, eventId, actor);
      await tx.insert(eventoLinksPortaria).values({ eventId, criadoPor: actor.userId });
      return { link: await this.montarLinkAtivo(tx, eventId) };
    });
  }

  /** Desativa o link ativo, se houver, sob a mesma trava do "Gerar". */
  async desativar(eventId: string, actor: EventoActor): Promise<RespostaLinkPortaria> {
    await this.carregarEvento(this.db, eventId, actor);
    await this.db.transaction(async (tx: DbTransaction) => {
      await this.travarEEncerrarAtivo(tx, eventId, actor);
    });
    return { link: null };
  }

  /**
   * Trava a linha do evento e desativa o link ativo. FOR NO KEY UPDATE serializa quem gera ou
   * desativa sem conflitar com o FOR KEY SHARE que as FKs tomam ao inserir pedidos do evento.
   */
  private async travarEEncerrarAtivo(tx: DbTransaction, eventId: string, actor: EventoActor): Promise<void> {
    await tx.execute(sql`SELECT id FROM eventos WHERE id = ${eventId} FOR NO KEY UPDATE`);
    const agora = new Date();
    await tx
      .update(eventoLinksPortaria)
      .set({ desativadoEm: agora, desativadoPor: actor.userId, updatedAt: agora })
      .where(and(eq(eventoLinksPortaria.eventId, eventId), isNull(eventoLinksPortaria.desativadoEm)));
  }

  /** Confere o código da portaria: assinatura, existência e validade, nessa ordem. */
  async resolver(codigo: string | undefined): Promise<{ linkId: string; eventId: string }> {
    const linkId = codigo ? lerCodigoPortaria(codigo) : null;
    if (!linkId) throw linkInvalido();

    const db = this.db;
    const [link] = await db
      .select({ id: eventoLinksPortaria.id, eventId: eventoLinksPortaria.eventId, desativadoEm: eventoLinksPortaria.desativadoEm })
      .from(eventoLinksPortaria)
      .where(eq(eventoLinksPortaria.id, linkId));
    if (!link) throw linkInvalido();
    if (link.desativadoEm) throw linkEncerrado();

    const validoAte = await this.validoAte(db, link.eventId);
    if (validoAte && Date.now() > validoAte.getTime()) throw linkEncerrado();
    return { linkId: link.id, eventId: link.eventId };
  }

  private async carregarEvento(db: Database | DbTransaction, eventId: string, actor: EventoActor): Promise<void> {
    const [evento] = await db.select({ schoolId: eventos.schoolId }).from(eventos).where(eq(eventos.id, eventId));
    if (!evento) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    assertSchoolScope(actor, evento.schoolId);
  }

  /** Maior fim de sessão aceita no check-in mais a folga; nulo quando não há sessão aceita. */
  private async validoAte(db: Database | DbTransaction, eventId: string): Promise<Date | null> {
    const [linha] = await db
      .select({ ultimoFim: sql<Date | null>`max(${eventoSessoes.endsAt})` })
      .from(eventoSessoes)
      .where(and(eq(eventoSessoes.eventId, eventId), inArray(eventoSessoes.status, [...STATUS_SESSAO_CHECKIN])));
    if (!linha?.ultimoFim) return null;
    return new Date(new Date(linha.ultimoFim).getTime() + HORAS_VALIDADE_APOS_SESSAO * MS_POR_HORA);
  }

  private async montarLinkAtivo(db: Database | DbTransaction, eventId: string): Promise<LinkPortaria | null> {
    const [linha] = await db
      .select({ id: eventoLinksPortaria.id, criadoEm: eventoLinksPortaria.createdAt, criadoPorNome: users.name })
      .from(eventoLinksPortaria)
      .innerJoin(users, eq(users.id, eventoLinksPortaria.criadoPor))
      .where(and(eq(eventoLinksPortaria.eventId, eventId), isNull(eventoLinksPortaria.desativadoEm)))
      .orderBy(desc(eventoLinksPortaria.createdAt))
      .limit(1);
    if (!linha) return null;

    const validoAte = await this.validoAte(db, eventId);
    return {
      codigo: gerarCodigoPortaria(linha.id),
      criadoEm: linha.criadoEm.toISOString(),
      criadoPorNome: linha.criadoPorNome,
      validoAte: validoAte ? validoAte.toISOString() : null,
      vencido: validoAte ? Date.now() > validoAte.getTime() : false,
    };
  }
}
