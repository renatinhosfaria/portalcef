import { Injectable, NotFoundException } from "@nestjs/common";
import {
  and,
  asc,
  desc,
  eq,
  eventoAuditorias,
  eventoIngressos,
  eventoInventarioAssentos,
  eventoItensPedido,
  eventoLocais,
  eventoMapaAssentos,
  eventoParticipantes,
  eventoPedidos,
  eventoSessoes,
  eventoTiposIngresso,
  eventos,
  inArray,
  type Database,
} from "@essencia/db";
import type { CorrigirContatoPedidoInput } from "@essencia/shared/schemas";
import type { EventoActor, PedidoAdminResumo, PedidoComIngressos } from "@essencia/shared/types";
import { DatabaseService } from "../../common/database/database.service";
import { assertSchoolScope } from "./eventos.service";
import { montarPedidoComIngressos } from "./montar-pedido-ingressos";

/** Pedidos pagos que aparecem no painel. */
const STATUS_PEDIDOS = ["CONFIRMADO", "USADO"];
/** Ingressos que ainda valem; reemitidos, revogados e cancelados ficam de fora. */
const STATUS_INGRESSOS = ["EMITIDO", "USADO"];

@Injectable()
export class EventosPedidosAdminService {
  constructor(private readonly database: DatabaseService) {}

  private get db(): Database {
    return this.database.db;
  }

  async listar(eventId: string, actor: EventoActor): Promise<PedidoAdminResumo[]> {
    await this.carregarEvento(this.db, eventId, actor);
    return this.resumos(this.db, eventId);
  }

  /** Voucher do pedido, igual ao da página pública, mas sem exigir evento publicado. */
  async obterVoucher(eventId: string, orderId: string, actor: EventoActor): Promise<PedidoComIngressos> {
    await this.carregarEvento(this.db, eventId, actor);
    const [linha]: any[] = await this.db
      .select({ order: eventoPedidos, event: eventos, session: eventoSessoes, location: eventoLocais })
      .from(eventoPedidos)
      .innerJoin(eventos, eq(eventos.id, eventoPedidos.eventId))
      .innerJoin(eventoSessoes, eq(eventoSessoes.id, eventoPedidos.sessionId))
      .leftJoin(eventoLocais, eq(eventoLocais.id, eventoSessoes.locationId))
      .where(and(eq(eventoPedidos.id, orderId), eq(eventoPedidos.eventId, eventId)));
    if (!linha || linha.order.origin !== "VENDA" || !STATUS_PEDIDOS.includes(linha.order.status)) {
      throw new NotFoundException({ code: "ORDER_NOT_FOUND", message: "Pedido não encontrado" });
    }
    return montarPedidoComIngressos(this.db, { ...linha.order, event: linha.event, session: linha.session, location: linha.location });
  }

  /** Corrige e-mail e telefone de um pedido pago, com motivo, na mesma transação da auditoria. */
  async corrigirContato(eventId: string, orderId: string, input: CorrigirContatoPedidoInput, actor: EventoActor): Promise<PedidoAdminResumo> {
    return this.db.transaction(async (tx: any) => {
      await this.carregarEvento(tx, eventId, actor);
      const [pedido]: any[] = await tx
        .select()
        .from(eventoPedidos)
        .where(and(eq(eventoPedidos.id, orderId), eq(eventoPedidos.eventId, eventId)))
        .for("update");
      if (!pedido || pedido.origin !== "VENDA" || !STATUS_PEDIDOS.includes(pedido.status)) {
        throw new NotFoundException({ code: "ORDER_NOT_FOUND", message: "Pedido não encontrado" });
      }

      const depois = { email: input.email.trim().toLowerCase(), phone: input.phone.replace(/\D/g, "").slice(0, 30) };
      const antes = { email: pedido.buyerEmail ?? null, phone: pedido.buyerPhone ?? null };
      if (antes.email !== depois.email || antes.phone !== depois.phone) {
        await tx.update(eventoPedidos).set({ buyerEmail: depois.email, buyerPhone: depois.phone, updatedAt: new Date() }).where(eq(eventoPedidos.id, orderId));
        await tx.insert(eventoAuditorias).values({
          eventId,
          sessionId: pedido.sessionId,
          actorId: actor.userId,
          actorRole: actor.role,
          action: "CONTATO_ALTERADO",
          resourceType: "evento_pedido",
          resourceId: orderId,
          reason: input.motivo,
          metadata: { antes, depois },
        });
      }
      const [resumo] = await this.resumos(tx, eventId, orderId);
      if (!resumo) throw new NotFoundException({ code: "ORDER_NOT_FOUND", message: "Pedido não encontrado" });
      return resumo;
    });
  }

  protected async carregarEvento(db: any, eventId: string, actor: EventoActor): Promise<void> {
    const [event] = await db.select().from(eventos).where(eq(eventos.id, eventId));
    if (!event) throw new NotFoundException({ code: "EVENT_NOT_FOUND", message: "Evento não encontrado" });
    assertSchoolScope(actor, event.schoolId);
  }

  /** Pedidos de venda pagos do evento (ou só `orderId`), com os ingressos válidos agrupados. */
  protected async resumos(db: any, eventId: string, orderId?: string): Promise<PedidoAdminResumo[]> {
    const filtros = [
      eq(eventoPedidos.eventId, eventId),
      eq(eventoPedidos.origin, "VENDA"),
      inArray(eventoPedidos.status, STATUS_PEDIDOS),
      inArray(eventoIngressos.status, STATUS_INGRESSOS),
    ];
    if (orderId) filtros.push(eq(eventoPedidos.id, orderId));
    const linhas: any[] = await db
      .select({ ingresso: eventoIngressos, pedido: eventoPedidos, participante: eventoParticipantes, item: eventoItensPedido, tipo: eventoTiposIngresso, assento: eventoMapaAssentos, sessao: eventoSessoes })
      .from(eventoIngressos)
      .innerJoin(eventoPedidos, eq(eventoPedidos.id, eventoIngressos.orderId))
      .innerJoin(eventoParticipantes, eq(eventoParticipantes.id, eventoIngressos.participantId))
      .innerJoin(eventoItensPedido, eq(eventoItensPedido.id, eventoIngressos.itemId))
      .innerJoin(eventoTiposIngresso, eq(eventoTiposIngresso.id, eventoItensPedido.ticketTypeId))
      .innerJoin(eventoInventarioAssentos, eq(eventoInventarioAssentos.id, eventoIngressos.inventorySeatId))
      .innerJoin(eventoMapaAssentos, eq(eventoMapaAssentos.id, eventoInventarioAssentos.seatId))
      .innerJoin(eventoSessoes, eq(eventoSessoes.id, eventoIngressos.sessionId))
      .where(and(...filtros))
      .orderBy(desc(eventoPedidos.confirmedAt), asc(eventoIngressos.numero));

    const porPedido = new Map<string, PedidoAdminResumo>();
    for (const { ingresso, pedido, participante, item, tipo, assento, sessao } of linhas) {
      let resumo = porPedido.get(pedido.id);
      if (!resumo) {
        resumo = {
          id: pedido.id,
          orderNumber: pedido.orderNumber,
          status: pedido.status,
          sessionId: pedido.sessionId,
          sessionStartsAt: sessao.startsAt,
          buyerName: pedido.buyerName ?? null,
          buyerEmail: pedido.buyerEmail ?? null,
          buyerPhone: pedido.buyerPhone ?? null,
          totalCents: Number(pedido.totalCents ?? 0),
          confirmedAt: pedido.confirmedAt ?? null,
          ingressos: [],
        };
        porPedido.set(pedido.id, resumo);
      }
      resumo.ingressos.push({
        numero: ingresso.numero,
        participantName: participante.fullName ?? "",
        studentName: participante.studentName ?? null,
        rowLabel: assento.rowLabel,
        seatNumber: assento.seatNumber,
        ticketTypeName: item.pricingEvidence?.pacote?.nomeTipo ?? tipo.name ?? "",
        status: ingresso.status,
      });
    }
    return [...porPedido.values()];
  }
}
