import { Injectable, NotFoundException } from "@nestjs/common";
import {
  and,
  eq,
  eventoCupons,
  eventoIngressos,
  eventoInventarioAssentos,
  eventoItensPedido,
  eventoPagamentos,
  eventoPedidos,
  eventoSessoes,
  eventoTiposIngresso,
  eventos,
  inArray,
  sql,
  type Database,
} from "@essencia/db";
import type { EventoActor, RelatorioFinanceiroEvento, RelatorioVendasEvento } from "@essencia/shared/types";
import { DatabaseService } from "../../common/database/database.service";
import { assertSchoolScope } from "./eventos.service";
import {
  montarRelatorioFinanceiro,
  montarRelatorioVendas,
  STATUS_PEDIDO_PAGO,
  type DadosRelatorioEvento,
} from "./relatorios-evento";

type EventoResumo = DadosRelatorioEvento["evento"];
/** Pedido como vem do banco: os descontos podem ser nulos. */
type PedidoDoBanco = Omit<DadosRelatorioEvento["pedidos"][number], "offerDiscountCents" | "couponDiscountCents"> & {
  offerDiscountCents: number | null;
  couponDiscountCents: number | null;
};

/** Relatórios de vendas e financeiro do evento: carrega os dados em poucas consultas e delega o cálculo. */
@Injectable()
export class EventosRelatoriosService {
  constructor(private readonly database: DatabaseService) {}

  private get db(): Database {
    return this.database.db;
  }

  async vendas(eventId: string, actor: EventoActor): Promise<RelatorioVendasEvento> {
    const evento = await this.carregarEvento(eventId, actor);
    return montarRelatorioVendas(await this.carregarDados(evento), new Date());
  }

  async financeiro(eventId: string, actor: EventoActor): Promise<RelatorioFinanceiroEvento> {
    const evento = await this.carregarEvento(eventId, actor);
    return montarRelatorioFinanceiro(await this.carregarDados(evento), new Date());
  }

  /** Público para o teste de integração. Nenhuma consulta é feita por pedido. */
  async carregarDados(evento: EventoResumo): Promise<DadosRelatorioEvento> {
    const db = this.db;
    // Pedidos pagos do evento, de qualquer origem: as tabelas filhas ligam-se a eles por junção,
    // o que dispensa listas de ids (e o caso da lista vazia).
    const pedidoDoEvento = and(eq(eventoPedidos.eventId, evento.id), inArray(eventoPedidos.status, [...STATUS_PEDIDO_PAGO]));

    // Uma transação só de leitura dá foto única às 8 consultas (um checkout que confirme no meio não
    // desfaz a soma) e as mantém numa conexão só do pool.
    const [sessoes, inventario, pedidos, itens, ingressos, pagamentos, tiposIngresso, cupons] = await db.transaction(
      async (tx: any) => Promise.all([
        tx.select({ id: eventoSessoes.id, startsAt: eventoSessoes.startsAt, status: eventoSessoes.status }).from(eventoSessoes).where(eq(eventoSessoes.eventId, evento.id)),
        tx
          .select({
            sessionId: eventoInventarioAssentos.sessionId,
            status: eventoInventarioAssentos.status,
            quantidade: sql<number>`count(*)::int`,
          })
          .from(eventoInventarioAssentos)
          .innerJoin(eventoSessoes, eq(eventoSessoes.id, eventoInventarioAssentos.sessionId))
          .where(eq(eventoSessoes.eventId, evento.id))
          .groupBy(eventoInventarioAssentos.sessionId, eventoInventarioAssentos.status),
        tx
          .select({
            id: eventoPedidos.id,
            orderNumber: eventoPedidos.orderNumber,
            sessionId: eventoPedidos.sessionId,
            origin: eventoPedidos.origin,
            status: eventoPedidos.status,
            totalCents: eventoPedidos.totalCents,
            offerDiscountCents: eventoPedidos.offerDiscountCents,
            couponDiscountCents: eventoPedidos.couponDiscountCents,
            appliedCouponId: eventoPedidos.appliedCouponId,
          })
          .from(eventoPedidos)
          .where(pedidoDoEvento),
        tx
          .select({ orderId: eventoItensPedido.orderId, ticketTypeId: eventoItensPedido.ticketTypeId, totalPriceCents: eventoItensPedido.totalPriceCents })
          .from(eventoItensPedido)
          .innerJoin(eventoPedidos, eq(eventoPedidos.id, eventoItensPedido.orderId))
          .where(pedidoDoEvento),
        tx
          .select({ orderId: eventoIngressos.orderId, ticketTypeId: eventoItensPedido.ticketTypeId, status: eventoIngressos.status })
          .from(eventoIngressos)
          .innerJoin(eventoItensPedido, eq(eventoItensPedido.id, eventoIngressos.itemId))
          .innerJoin(eventoPedidos, eq(eventoPedidos.id, eventoIngressos.orderId))
          .where(pedidoDoEvento),
        tx
          .select({
            orderId: eventoPagamentos.orderId,
            method: eventoPagamentos.method,
            taxaStripeCents: eventoPagamentos.taxaStripeCents,
            estornadoCents: eventoPagamentos.estornadoCents,
            taxaSincronizadaEm: eventoPagamentos.taxaSincronizadaEm,
          })
          .from(eventoPagamentos)
          .innerJoin(eventoPedidos, eq(eventoPedidos.id, eventoPagamentos.orderId))
          .where(and(pedidoDoEvento, eq(eventoPagamentos.status, "APROVADO"))),
        tx
          .select({ id: eventoTiposIngresso.id, nome: eventoTiposIngresso.name, lugaresPorPacote: eventoTiposIngresso.lugaresPorPacote })
          .from(eventoTiposIngresso)
          .where(eq(eventoTiposIngresso.eventId, evento.id)),
        tx.select({ id: eventoCupons.id, codigo: eventoCupons.code, nome: eventoCupons.name }).from(eventoCupons).where(eq(eventoCupons.eventId, evento.id)),
      ]),
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );

    return {
      evento,
      sessoes,
      inventario,
      pedidos: pedidos.map((pedido: PedidoDoBanco) => ({
        ...pedido,
        offerDiscountCents: pedido.offerDiscountCents ?? 0,
        couponDiscountCents: pedido.couponDiscountCents ?? 0,
      })),
      itens,
      ingressos,
      pagamentos,
      tiposIngresso,
      cupons,
    };
  }

  private async carregarEvento(eventId: string, actor: EventoActor): Promise<EventoResumo> {
    const [event]: any[] = await this.db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    assertSchoolScope(actor, event.schoolId);
    return { id: event.id, titulo: event.title };
  }
}
