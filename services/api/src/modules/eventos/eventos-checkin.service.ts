import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  and,
  asc,
  desc,
  eq,
  eventoCheckins,
  eventoIngressos,
  eventoInventarioAssentos,
  eventoItensPedido,
  eventoMapaAssentos,
  eventoPagamentos,
  eventoParticipantes,
  eventoPedidos,
  eventoSessoes,
  eventoTiposIngresso,
  eventos,
  inArray,
  isNull,
  sql,
  users,
  type Database,
} from "@essencia/db";
import { normalizarNumeroIngresso } from "@essencia/shared/eventos/ingresso";
import type { ConsultarCheckinInput } from "@essencia/shared/schemas";
import type { CartaoCheckin, ContagemCheckin, EventoActor, SessoesCheckin } from "@essencia/shared/types";
import { DatabaseService } from "../../common/database/database.service";
import { classificarIngressoCheckin, STATUS_SESSAO_CHECKIN } from "./checkin-regras";
import { assertSchoolScope } from "./eventos.service";
import { STATUS_INGRESSO_VALIDO, STATUS_PEDIDO_PAGO } from "./relatorios-evento";
import { lerTokenIngresso } from "./token-ingresso";

/** Resultados de evento_checkins que contam como entrada. */
const RESULTADOS_ENTRADA = ["VALIDO", "REENTRADA"] as const;

/**
 * Check-in na porta do evento. Este arquivo tem os caminhos de leitura (sessões e consulta do ingresso);
 * os auxiliares protegidos são reusados dentro das transações de confirmar, reentrada e desfazer.
 */
@Injectable()
export class EventosCheckinService {
  constructor(private readonly database: DatabaseService) {}

  private get db(): Database {
    return this.database.db;
  }

  /** Sessões aceitas no check-in, em ordem de início, com a contagem de cada uma. */
  async sessoes(eventId: string, actor: EventoActor): Promise<SessoesCheckin> {
    const db = this.db;
    const evento = await this.carregarEvento(db, eventId, actor);
    const [sessoes, contagens]: [any[], any[]] = await Promise.all([
      db
        .select({ id: eventoSessoes.id, startsAt: eventoSessoes.startsAt, endsAt: eventoSessoes.endsAt, status: eventoSessoes.status })
        .from(eventoSessoes)
        .where(and(eq(eventoSessoes.eventId, eventId), inArray(eventoSessoes.status, [...STATUS_SESSAO_CHECKIN])))
        .orderBy(asc(eventoSessoes.startsAt)),
      this.consultaContagem(db, eq(eventoPedidos.eventId, eventId)),
    ]);
    const porSessao = new Map<string, ContagemCheckin>(contagens.map((linha) => [linha.sessionId, { entraram: linha.entraram, total: linha.total }]));
    return {
      evento: { id: evento.id, nome: evento.title },
      sessoes: sessoes.map((sessao) => ({
        id: sessao.id,
        startsAt: sessao.startsAt.toISOString(),
        endsAt: sessao.endsAt.toISOString(),
        status: sessao.status,
        ...(porSessao.get(sessao.id) ?? { entraram: 0, total: 0 }),
      })),
    };
  }

  /** Só lê: localiza o ingresso pelo QR ou pelo número e devolve o cartão com a situação. */
  async consultar(eventId: string, input: ConsultarCheckinInput, actor: EventoActor): Promise<CartaoCheckin> {
    const db = this.db;
    await this.carregarEvento(db, eventId, actor);
    await this.sessaoAceita(db, eventId, input.sessaoId);
    const origemBusca = input.qr !== undefined ? "QR" : "NUMERO";
    const ingressoId = await this.localizarIngresso(db, input);
    return this.montarCartao(db, eventId, input.sessaoId, ingressoId, origemBusca);
  }

  protected async carregarEvento(db: any, eventId: string, actor: EventoActor): Promise<{ id: string; title: string }> {
    const [evento] = await db
      .select({ id: eventos.id, title: eventos.title, schoolId: eventos.schoolId })
      .from(eventos)
      .where(eq(eventos.id, eventId));
    if (!evento) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    assertSchoolScope(actor, evento.schoolId);
    return { id: evento.id, title: evento.title };
  }

  /** A sessão precisa ser do evento e estar publicada, esgotada ou encerrada. */
  protected async sessaoAceita(db: any, eventId: string, sessaoId: string): Promise<void> {
    const [sessao] = await db
      .select({ status: eventoSessoes.status })
      .from(eventoSessoes)
      .where(and(eq(eventoSessoes.id, sessaoId), eq(eventoSessoes.eventId, eventId)));
    if (!sessao || !(STATUS_SESSAO_CHECKIN as readonly string[]).includes(sessao.status)) {
      throw new ConflictException({ code: "SESSAO_INDISPONIVEL_CHECKIN", message: "Sessão indisponível para check-in" });
    }
  }

  /**
   * Cartão do ingresso como a portaria o vê. `ingressoId` nulo (QR inválido ou número inexistente)
   * dá NAO_ENCONTRADO sem consultar o banco. Um ingresso de outro evento não revela nada dele.
   */
  protected async montarCartao(
    db: any,
    eventId: string,
    sessaoId: string,
    ingressoId: string | null,
    origemBusca: "QR" | "NUMERO",
  ): Promise<CartaoCheckin> {
    const dados = ingressoId ? await this.carregarIngresso(db, ingressoId) : null;
    const resultado = classificarIngressoCheckin({
      eventId,
      sessaoId,
      origemBusca,
      ingresso: dados ? { status: dados.ingresso.status, sessionId: dados.ingresso.sessionId } : null,
      pedido: dados ? { eventId: dados.pedido.eventId, status: dados.pedido.status, totalCents: Number(dados.pedido.totalCents ?? 0) } : null,
      estornadoCents: dados?.estornadoCents ?? 0,
    });
    if (resultado.situacao === "NAO_ENCONTRADO") return { situacao: "NAO_ENCONTRADO", motivoNaoEncontrado: resultado.motivo };

    // Daqui em diante a regra garante que o ingresso foi carregado.
    const { ingresso, pedido, participante, item, tipo, assento, sessao } = dados;
    const cartao: CartaoCheckin = {
      situacao: resultado.situacao,
      ingresso: {
        id: ingresso.id,
        numero: ingresso.numero,
        participantName: participante.fullName ?? "",
        studentName: participante.studentName ?? null,
        rowLabel: assento.rowLabel,
        seatNumber: assento.seatNumber,
        ticketTypeName: pedido.origin === "CORTESIA" ? "Cortesia" : (item.pricingEvidence?.pacote?.nomeTipo ?? tipo.name ?? ""),
        orderNumber: pedido.orderNumber,
      },
    };
    if (resultado.estornoParcialCents !== undefined) cartao.estornoParcialCents = resultado.estornoParcialCents;
    if (resultado.situacao === "OUTRA_SESSAO") cartao.sessaoDoIngresso = { id: sessao.id, startsAt: sessao.startsAt.toISOString() };
    if (resultado.situacao === "JA_UTILIZADO") {
      const ultimaEntrada = await this.ultimaEntrada(db, ingresso.id);
      if (ultimaEntrada) cartao.ultimaEntrada = ultimaEntrada;
    }
    return cartao;
  }

  /** Entraram e total da sessão, numa consulta só. */
  protected async contagem(db: any, sessaoId: string): Promise<ContagemCheckin> {
    const [linha] = await this.consultaContagem(db, eq(eventoIngressos.sessionId, sessaoId));
    return { entraram: linha?.entraram ?? 0, total: linha?.total ?? 0 };
  }

  /**
   * Ingressos válidos de pedidos pagos (vendas e cortesias), agrupados por sessão do ingresso:
   * `total` conta todos e `entraram`, os USADO.
   */
  private consultaContagem(db: any, filtro: ReturnType<typeof eq>): Promise<Array<{ sessionId: string; entraram: number; total: number }>> {
    return db
      .select({
        sessionId: eventoIngressos.sessionId,
        entraram: sql<number>`count(*) filter (where ${eventoIngressos.status} = 'USADO')::int`,
        total: sql<number>`count(*)::int`,
      })
      .from(eventoIngressos)
      .innerJoin(eventoPedidos, eq(eventoPedidos.id, eventoIngressos.orderId))
      .where(
        and(
          filtro,
          inArray(eventoIngressos.status, [...STATUS_INGRESSO_VALIDO]),
          inArray(eventoPedidos.status, [...STATUS_PEDIDO_PAGO]),
        ),
      )
      .groupBy(eventoIngressos.sessionId);
  }

  /** Id do ingresso pelo signedToken do QR ou pelo número; null quando não há o que buscar. */
  private async localizarIngresso(db: any, input: ConsultarCheckinInput): Promise<string | null> {
    let filtro;
    if (input.qr !== undefined) {
      const signedToken = lerTokenIngresso(input.qr);
      if (!signedToken) return null;
      filtro = eq(eventoIngressos.signedToken, signedToken);
    } else {
      const numero = normalizarNumeroIngresso(input.numero ?? "");
      if (!numero) return null;
      filtro = eq(eventoIngressos.numero, numero);
    }
    const [linha] = await db.select({ id: eventoIngressos.id }).from(eventoIngressos).where(filtro);
    return linha?.id ?? null;
  }

  /** Ingresso com pedido, participante, tipo, assento e sessão, mais o estornado dos pagamentos aprovados. */
  private async carregarIngresso(db: any, ingressoId: string) {
    const [linha]: any[] = await db
      .select({
        ingresso: { id: eventoIngressos.id, numero: eventoIngressos.numero, status: eventoIngressos.status, sessionId: eventoIngressos.sessionId },
        pedido: {
          id: eventoPedidos.id,
          eventId: eventoPedidos.eventId,
          status: eventoPedidos.status,
          origin: eventoPedidos.origin,
          totalCents: eventoPedidos.totalCents,
          orderNumber: eventoPedidos.orderNumber,
        },
        participante: { fullName: eventoParticipantes.fullName, studentName: eventoParticipantes.studentName },
        item: { pricingEvidence: eventoItensPedido.pricingEvidence },
        tipo: { name: eventoTiposIngresso.name },
        assento: { rowLabel: eventoMapaAssentos.rowLabel, seatNumber: eventoMapaAssentos.seatNumber },
        sessao: { id: eventoSessoes.id, startsAt: eventoSessoes.startsAt },
      })
      .from(eventoIngressos)
      .innerJoin(eventoPedidos, eq(eventoPedidos.id, eventoIngressos.orderId))
      .innerJoin(eventoParticipantes, eq(eventoParticipantes.id, eventoIngressos.participantId))
      .innerJoin(eventoItensPedido, eq(eventoItensPedido.id, eventoIngressos.itemId))
      .innerJoin(eventoTiposIngresso, eq(eventoTiposIngresso.id, eventoItensPedido.ticketTypeId))
      .innerJoin(eventoInventarioAssentos, eq(eventoInventarioAssentos.id, eventoIngressos.inventorySeatId))
      .innerJoin(eventoMapaAssentos, eq(eventoMapaAssentos.id, eventoInventarioAssentos.seatId))
      .innerJoin(eventoSessoes, eq(eventoSessoes.id, eventoIngressos.sessionId))
      .where(eq(eventoIngressos.id, ingressoId));
    if (!linha) return null;

    const [pagamentos]: any[] = await db
      .select({ estornadoCents: sql<number>`coalesce(sum(${eventoPagamentos.estornadoCents}), 0)::int` })
      .from(eventoPagamentos)
      .where(and(eq(eventoPagamentos.orderId, linha.pedido.id), eq(eventoPagamentos.status, "APROVADO")));
    return { ...linha, estornadoCents: Number(pagamentos?.estornadoCents ?? 0) };
  }

  /** Entrada ativa (não desfeita) mais recente do ingresso, com o nome de quem registrou. */
  private async ultimaEntrada(db: any, ingressoId: string): Promise<CartaoCheckin["ultimaEntrada"] | null> {
    const [entrada] = await db
      .select({ em: eventoCheckins.checkedInAt, tipo: eventoCheckins.result, porNome: users.name })
      .from(eventoCheckins)
      .innerJoin(users, eq(users.id, eventoCheckins.checkedInBy))
      .where(
        and(
          eq(eventoCheckins.ticketId, ingressoId),
          isNull(eventoCheckins.desfeitoEm),
          inArray(eventoCheckins.result, [...RESULTADOS_ENTRADA]),
        ),
      )
      .orderBy(desc(eventoCheckins.checkedInAt), desc(eventoCheckins.createdAt))
      .limit(1);
    if (!entrada) return null;
    return { em: entrada.em.toISOString(), porNome: entrada.porNome, tipo: entrada.tipo };
  }
}
