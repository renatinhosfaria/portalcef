import { asc, eq, eventoIngressos, eventoInventarioAssentos, eventoItensPedido, eventoMapaAssentos, eventoParticipantes, eventoTiposIngresso } from "@essencia/db";
import type { IngressoPublico, PedidoComIngressos, PedidoPublicoResult } from "@essencia/shared/types";

export async function montarIngressosDoPedido(db: any, orderId: string): Promise<IngressoPublico[]> {
  const rows = await db
    .select({ ticket: eventoIngressos, item: eventoItensPedido, inventory: eventoInventarioAssentos, seat: eventoMapaAssentos, ticketType: eventoTiposIngresso, participant: eventoParticipantes })
    .from(eventoIngressos)
    .innerJoin(eventoItensPedido, eq(eventoItensPedido.id, eventoIngressos.itemId))
    .innerJoin(eventoInventarioAssentos, eq(eventoInventarioAssentos.id, eventoIngressos.inventorySeatId))
    .innerJoin(eventoMapaAssentos, eq(eventoMapaAssentos.id, eventoInventarioAssentos.seatId))
    .innerJoin(eventoTiposIngresso, eq(eventoTiposIngresso.id, eventoItensPedido.ticketTypeId))
    .innerJoin(eventoParticipantes, eq(eventoParticipantes.id, eventoIngressos.participantId))
    .where(eq(eventoIngressos.orderId, orderId));
  return rows.map((row: any) => ({
    numero: row.ticket?.numero,
    qrPayload: row.ticket?.qrPayload,
    rowLabel: row.seat?.rowLabel ?? row.inventory?.rowLabel ?? "",
    seatNumber: row.seat?.seatNumber ?? row.inventory?.seatNumber ?? "",
    ticketTypeName: row.item?.pricingEvidence?.pacote?.nomeTipo ?? row.ticketType?.name ?? row.item?.ticketTypeName ?? "",
    participantName: row.participant?.fullName ?? "",
    status: row.ticket?.status,
    priceCents: Number(row.item?.totalPriceCents ?? row.item?.unitPriceCents ?? 0),
  }));
}

/** Linha de `evento_pedidos` com evento e sessão (obrigatórios) e local (opcional), como o `getOrder` devolve. */
export type PedidoCarregado = Record<string, any> & {
  id: string;
  status: string;
  event: Record<string, any>;
  session: Record<string, any>;
  location?: Record<string, any> | null;
};

/** Monta o resumo do pedido, sem checar se o evento está publicado. */
export async function montarPedidoPublico(db: any, order: PedidoCarregado): Promise<PedidoPublicoResult> {
  const itemsQuery = db.select({ item: eventoItensPedido, inventory: eventoInventarioAssentos, seat: eventoMapaAssentos, ticket: eventoTiposIngresso }).from(eventoItensPedido).innerJoin(eventoInventarioAssentos, eq(eventoInventarioAssentos.id, eventoItensPedido.inventorySeatId)).innerJoin(eventoMapaAssentos, eq(eventoMapaAssentos.id, eventoInventarioAssentos.seatId)).innerJoin(eventoTiposIngresso, eq(eventoTiposIngresso.id, eventoItensPedido.ticketTypeId)).where(eq(eventoItensPedido.orderId, order.id));
  const rows = typeof itemsQuery.orderBy === "function" ? await itemsQuery.orderBy(asc(eventoItensPedido.createdAt)) : await itemsQuery;
  const orderedRows = [...rows].sort((left: any, right: any) => (left.item?.pricingEvidence?.participantIndex ?? Number.MAX_SAFE_INTEGER) - (right.item?.pricingEvidence?.participantIndex ?? Number.MAX_SAFE_INTEGER));
  const snapshot = order.appliedOffer ?? orderedRows.find((row: any) => row.item?.pricingEvidence?.offerSnapshot)?.item?.pricingEvidence?.offerSnapshot ?? null;
  const couponSnapshot = order.couponSnapshot ?? order.appliedCoupon ?? orderedRows.find((row: any) => row.item?.pricingEvidence?.couponSnapshot)?.item?.pricingEvidence?.couponSnapshot ?? null;
  return { orderNumber: order.orderNumber, status: order.status, eventTitle: order.event?.title ?? "", eventSlug: order.event?.slug ?? "", sessionId: order.session?.id ?? order.sessionId, expiresAt: order.expiresAt ?? null, session: { startsAt: order.session?.startsAt, endsAt: order.session?.endsAt }, subtotalCents: order.subtotalCents ?? order.totalCents, offerDiscountCents: order.offerDiscountCents ?? order.discountCents ?? 0, couponDiscountCents: order.couponDiscountCents ?? 0, discountCents: order.discountCents ?? 0, totalCents: order.totalCents, appliedOffer: snapshot, appliedCoupon: couponSnapshot, items: orderedRows.map((row: any) => ({ ...(row.item?.pricingEvidence?.pacote ? { pacote: row.item.pricingEvidence.pacote } : {}), seatId: row.inventory?.seatId, ticketTypeId: row.item?.ticketTypeId, participantIndex: row.item?.pricingEvidence?.participantIndex, unitPriceCents: row.item?.unitPriceCents, totalPriceCents: row.item?.totalPriceCents, rowLabel: row.seat?.rowLabel ?? row.inventory?.rowLabel ?? "", seatNumber: row.seat?.seatNumber ?? row.inventory?.seatNumber ?? "", ticketTypeName: row.ticket?.name ?? row.item?.ticketTypeName ?? "" })) };
}

/** Resumo do pedido com comprador, evento e ingressos; os ingressos só vêm com o pedido pago. */
export async function montarPedidoComIngressos(db: any, order: PedidoCarregado): Promise<PedidoComIngressos> {
  const pedido = await montarPedidoPublico(db, order);
  const tickets = ["CONFIRMADO", "USADO"].includes(order.status)
    ? await montarIngressosDoPedido(db, order.id)
    : [];

  return {
    ...pedido,
    buyerName: order.buyerName ?? null,
    event: {
      title: order.event?.title ?? "",
      slug: order.event?.slug ?? "",
      imageUrl: order.event?.imageUrl ?? null,
      locationName: order.location?.name ?? order.event?.locationName ?? order.session?.locationName ?? null,
      classificacaoEtaria: order.event?.classificacaoEtaria ?? null,
    },
    tickets,
  };
}
