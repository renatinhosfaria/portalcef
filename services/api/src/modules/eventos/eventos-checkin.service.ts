import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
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
  gte,
  inArray,
  isNull,
  sql,
  users,
  type Database,
} from "@essencia/db";
import { normalizarNumeroIngresso } from "@essencia/shared/eventos/ingresso";
import type { ConfirmarCheckinInput, ConsultarCheckinInput, ReentradaCheckinInput } from "@essencia/shared/schemas";
import type {
  CartaoCheckin,
  ContagemCheckin,
  EntradaCheckinResumo,
  EventoActor,
  RespostaEntradaCheckin,
  SessoesCheckin,
} from "@essencia/shared/types";
import { DatabaseService } from "../../common/database/database.service";
import { classificarIngressoCheckin, STATUS_SESSAO_CHECKIN } from "./checkin-regras";
import { assertSchoolScope } from "./eventos.service";
import { STATUS_INGRESSO_VALIDO, STATUS_PEDIDO_PAGO } from "./relatorios-evento";
import { lerTokenIngresso } from "./token-ingresso";

type DbTransaction = Parameters<Database["transaction"]>[0] extends (tx: infer T) => unknown ? T : never;

/** Quem opera o check-in: uma pessoa logada no painel ou o link da portaria, de um celular. */
export type OperadorCheckin =
  | { tipo: "USUARIO"; actor: EventoActor }
  | { tipo: "LINK"; linkId: string; aparelho: string };

/** Nome mostrado nas entradas feitas pelo link, que não têm usuário. */
export const ROTULO_LINK_PORTARIA = "Link da portaria";

/** Resultados de evento_checkins que contam como entrada. */
const RESULTADOS_ENTRADA = ["VALIDO", "REENTRADA"] as const;

/** Tamanho da lista "Minhas últimas entradas". */
const LIMITE_MINHAS_ENTRADAS = 10;

/** O cartão vai junto para a tela trocar o que mostra sem consultar de novo. */
const situacaoMudou = (cartao: CartaoCheckin) =>
  new ConflictException({ code: "CHECKIN_SITUACAO_MUDOU", message: "A situação do ingresso mudou", details: { cartao } });

const entradaNaoEncontrada = () => new NotFoundException({ code: "CHECKIN_NAO_ENCONTRADO", message: "Entrada não encontrada" });

/**
 * Check-in na porta do evento: consulta do ingresso, confirmação, reentrada e desfazer.
 * Toda escrita trava antes o ingresso (`FOR UPDATE`) e só então reclassifica, na mesma transação;
 * assim duas confirmações simultâneas do mesmo ingresso geram uma entrada só.
 */
@Injectable()
export class EventosCheckinService {
  constructor(private readonly database: DatabaseService) {}

  private get db(): Database {
    return this.database.db;
  }

  /** Sessões aceitas no check-in, em ordem de início, com a contagem de cada uma. */
  async sessoes(eventId: string, operador: OperadorCheckin): Promise<SessoesCheckin> {
    const db = this.db;
    const evento = await this.carregarEvento(db, eventId, operador);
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
  async consultar(eventId: string, input: ConsultarCheckinInput, operador: OperadorCheckin): Promise<CartaoCheckin> {
    const db = this.db;
    await this.carregarEvento(db, eventId, operador);
    await this.sessaoAceita(db, eventId, input.sessaoId);
    const origemBusca = input.qr !== undefined ? "QR" : "NUMERO";
    const ingressoId = await this.localizarIngresso(db, input);
    return this.montarCartao(db, eventId, input.sessaoId, ingressoId, origemBusca);
  }

  /** Primeira entrada: exige a situação VALIDO, marca o ingresso USADO e grava a entrada VALIDO. */
  async confirmar(eventId: string, input: ConfirmarCheckinInput, operador: OperadorCheckin): Promise<RespostaEntradaCheckin> {
    return this.db.transaction(async (tx: DbTransaction) => {
      const cartao = await this.travarEReclassificar(tx, eventId, input, operador);
      if (cartao.situacao !== "VALIDO") throw situacaoMudou(cartao);
      const agora = new Date();
      await tx
        .update(eventoIngressos)
        .set({ status: "USADO", usedAt: agora, updatedAt: agora })
        .where(eq(eventoIngressos.id, input.ingressoId));
      const checkinId = await this.gravarEntrada(tx, input, "VALIDO", null, agora, operador);
      return this.respostaEntrada(tx, eventId, input, checkinId);
    });
  }

  /** Entrada liberada de novo: exige a situação JA_UTILIZADO e grava REENTRADA com o motivo. O ingresso não muda. */
  async reentrada(eventId: string, input: ReentradaCheckinInput, operador: OperadorCheckin): Promise<RespostaEntradaCheckin> {
    return this.db.transaction(async (tx: DbTransaction) => {
      const cartao = await this.travarEReclassificar(tx, eventId, input, operador);
      if (cartao.situacao !== "JA_UTILIZADO") throw situacaoMudou(cartao);
      const checkinId = await this.gravarEntrada(tx, input, "REENTRADA", input.motivo, new Date(), operador);
      return this.respostaEntrada(tx, eventId, input, checkinId);
    });
  }

  /**
   * Marca a entrada como desfeita; nenhuma linha é apagada. Desfazer uma entrada VALIDO devolve o
   * ingresso a EMITIDO só se ele ainda estiver USADO: um ingresso cancelado nesse meio-tempo continua cancelado.
   */
  async desfazer(eventId: string, checkinId: string, operador: OperadorCheckin): Promise<{ contagem: ContagemCheckin }> {
    return this.db.transaction(async (tx: DbTransaction) => {
      await this.carregarEvento(tx, eventId, operador);
      // Leitura sem trava só para achar o ingresso (ticket_id não muda). As travas seguem a ordem
      // de confirmar e reentrada, ingresso e depois entrada, e a entrada é relida já travada.
      const [previa] = await tx
        .select({ ticketId: eventoCheckins.ticketId })
        .from(eventoCheckins)
        .innerJoin(eventoSessoes, eq(eventoSessoes.id, eventoCheckins.sessionId))
        .where(
          and(
            eq(eventoCheckins.id, checkinId),
            eq(eventoSessoes.eventId, eventId),
            inArray(eventoCheckins.result, [...RESULTADOS_ENTRADA]),
          ),
        );
      if (!previa) throw entradaNaoEncontrada();
      const [ingresso] = await tx
        .select({ status: eventoIngressos.status })
        .from(eventoIngressos)
        .where(eq(eventoIngressos.id, previa.ticketId))
        .for("update");
      const [entrada] = await tx
        .select({
          ticketId: eventoCheckins.ticketId,
          sessionId: eventoCheckins.sessionId,
          result: eventoCheckins.result,
          checkedInAt: eventoCheckins.checkedInAt,
          desfeitoEm: eventoCheckins.desfeitoEm,
          linkId: eventoCheckins.linkId,
          aparelho: eventoCheckins.aparelho,
        })
        .from(eventoCheckins)
        .where(eq(eventoCheckins.id, checkinId))
        .for("update");
      if (!ingresso || !entrada) throw entradaNaoEncontrada();
      if (operador.tipo === "LINK" && (entrada.linkId !== operador.linkId || entrada.aparelho !== operador.aparelho)) {
        throw new ForbiddenException({ code: "CHECKIN_DE_OUTRO_APARELHO", message: "Esta entrada não foi feita neste celular." });
      }
      if (entrada.desfeitoEm) {
        throw new ConflictException({ code: "CHECKIN_JA_DESFEITO", message: "Esta entrada já foi desfeita" });
      }
      if (entrada.result === "VALIDO") {
        // Reentrada ativa posterior depende desta entrada: precisa ser desfeita antes.
        const [reentradaAtiva] = await tx
          .select({ id: eventoCheckins.id })
          .from(eventoCheckins)
          .where(
            and(
              eq(eventoCheckins.ticketId, entrada.ticketId),
              eq(eventoCheckins.result, "REENTRADA"),
              isNull(eventoCheckins.desfeitoEm),
              gte(eventoCheckins.checkedInAt, entrada.checkedInAt),
            ),
          )
          .limit(1);
        if (reentradaAtiva) {
          throw new ConflictException({ code: "CHECKIN_TEM_REENTRADA", message: "Desfaça antes a reentrada" });
        }
      }

      const agora = new Date();
      await tx
        .update(eventoCheckins)
        .set({
          desfeitoEm: agora,
          ...(operador.tipo === "USUARIO" ? { desfeitoPor: operador.actor.userId } : { desfeitoPorLinkId: operador.linkId }),
          updatedAt: agora,
        })
        .where(eq(eventoCheckins.id, checkinId));
      if (entrada.result === "VALIDO" && ingresso.status === "USADO") {
        await tx
          .update(eventoIngressos)
          .set({ status: "EMITIDO", usedAt: null, updatedAt: agora })
          .where(eq(eventoIngressos.id, entrada.ticketId));
      }
      return { contagem: await this.contagem(tx, entrada.sessionId) };
    });
  }

  /** Últimas entradas ativas (não desfeitas) da sessão registradas pelo operador (usuário logado, ou link e celular), da mais recente para a mais antiga. */
  async minhasEntradas(eventId: string, sessaoId: string, operador: OperadorCheckin): Promise<EntradaCheckinResumo[]> {
    const db = this.db;
    await this.carregarEvento(db, eventId, operador);
    await this.sessaoAceita(db, eventId, sessaoId);
    // O filtro de resultado só deixa passar VALIDO e REENTRADA.
    const linhas: Array<Omit<EntradaCheckinResumo, "em" | "participantName"> & { em: Date; participantName: string | null }> = await db
      .select({
        id: eventoCheckins.id,
        tipo: eventoCheckins.result,
        em: eventoCheckins.checkedInAt,
        numero: eventoIngressos.numero,
        participantName: eventoParticipantes.fullName,
        rowLabel: eventoMapaAssentos.rowLabel,
        seatNumber: eventoMapaAssentos.seatNumber,
      })
      .from(eventoCheckins)
      .innerJoin(eventoIngressos, eq(eventoIngressos.id, eventoCheckins.ticketId))
      .innerJoin(eventoParticipantes, eq(eventoParticipantes.id, eventoIngressos.participantId))
      .innerJoin(eventoInventarioAssentos, eq(eventoInventarioAssentos.id, eventoIngressos.inventorySeatId))
      .innerJoin(eventoMapaAssentos, eq(eventoMapaAssentos.id, eventoInventarioAssentos.seatId))
      .where(
        and(
          eq(eventoCheckins.sessionId, sessaoId),
          operador.tipo === "USUARIO"
            ? eq(eventoCheckins.checkedInBy, operador.actor.userId)
            : and(eq(eventoCheckins.linkId, operador.linkId), eq(eventoCheckins.aparelho, operador.aparelho)),
          isNull(eventoCheckins.desfeitoEm),
          inArray(eventoCheckins.result, [...RESULTADOS_ENTRADA]),
        ),
      )
      .orderBy(desc(eventoCheckins.checkedInAt), desc(eventoCheckins.createdAt))
      .limit(LIMITE_MINHAS_ENTRADAS);
    return linhas.map((linha) => ({
      id: linha.id,
      tipo: linha.tipo,
      em: linha.em.toISOString(),
      numero: linha.numero,
      participantName: linha.participantName ?? "",
      rowLabel: linha.rowLabel,
      seatNumber: linha.seatNumber,
    }));
  }

  protected async carregarEvento(db: any, eventId: string, operador: OperadorCheckin): Promise<{ id: string; title: string }> {
    const [evento] = await db
      .select({ id: eventos.id, title: eventos.title, schoolId: eventos.schoolId })
      .from(eventos)
      .where(eq(eventos.id, eventId));
    if (!evento) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    // O link não tem escola: o eventId vem do próprio link, resolvido pelo controller.
    if (operador.tipo === "USUARIO") assertSchoolScope(operador.actor, evento.schoolId);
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

  /**
   * Início comum de confirmar e reentrada: escopo, sessão, trava do ingresso e a situação
   * recalculada depois da trava. Quem chega em segundo espera o commit do primeiro e já lê o ingresso
   * atualizado. Um id inexistente ou de outro evento sai como NAO_ENCONTRADO.
   */
  private async travarEReclassificar(
    tx: DbTransaction,
    eventId: string,
    input: { sessaoId: string; ingressoId: string },
    operador: OperadorCheckin,
  ): Promise<CartaoCheckin> {
    await this.carregarEvento(tx, eventId, operador);
    await this.sessaoAceita(tx, eventId, input.sessaoId);
    await tx.select({ id: eventoIngressos.id }).from(eventoIngressos).where(eq(eventoIngressos.id, input.ingressoId)).for("update");
    return this.montarCartao(tx, eventId, input.sessaoId, input.ingressoId, "NUMERO");
  }

  private async gravarEntrada(
    tx: DbTransaction,
    input: { sessaoId: string; ingressoId: string },
    result: (typeof RESULTADOS_ENTRADA)[number],
    reason: string | null,
    em: Date,
    operador: OperadorCheckin,
  ): Promise<string> {
    const [entrada] = await tx
      .insert(eventoCheckins)
      .values({
        ticketId: input.ingressoId,
        sessionId: input.sessaoId,
        result,
        reason,
        checkedInAt: em,
        ...(operador.tipo === "USUARIO" ? { checkedInBy: operador.actor.userId } : { linkId: operador.linkId, aparelho: operador.aparelho }),
      })
      .returning({ id: eventoCheckins.id });
    return entrada.id;
  }

  /** Cartão remontado depois da escrita (JA_UTILIZADO, com a entrada recém-gravada) e a contagem da sessão. */
  private async respostaEntrada(
    tx: DbTransaction,
    eventId: string,
    input: { sessaoId: string; ingressoId: string },
    checkinId: string,
  ): Promise<RespostaEntradaCheckin> {
    const cartao = await this.montarCartao(tx, eventId, input.sessaoId, input.ingressoId, "NUMERO");
    const contagem = await this.contagem(tx, input.sessaoId);
    return { checkinId, cartao, contagem };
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
      .leftJoin(users, eq(users.id, eventoCheckins.checkedInBy))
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
    return { em: entrada.em.toISOString(), porNome: entrada.porNome ?? ROTULO_LINK_PORTARIA, tipo: entrada.tipo };
  }
}
