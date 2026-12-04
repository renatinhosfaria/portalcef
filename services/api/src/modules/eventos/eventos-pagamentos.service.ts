import { BadRequestException, Injectable, NotFoundException, ConflictException, Optional } from "@nestjs/common";
import {
  and,
  eq,
  eventoAuditorias,
  eventoInventarioAssentos,
  eventoItensPedido,
  eventoPagamentos,
  eventoPedidos,
  eventoReservas,
  lte,
  or,
  sql,
  type Database,
} from "@essencia/db";
import { DatabaseService } from "../../common/database/database.service";
import { EventosCuponsService } from "./eventos-cupons.service";
import { EventosConfirmacaoService } from "./eventos-confirmacao.service";

type ConfirmarCheckoutInput = {
  checkoutSessionId: string;
  paymentIntentId?: string;
  amountCents: number;
  method?: "card" | "pix";
  eventOrderId?: string;
  chaveCheckout?: string;
};

type FalharCheckoutInput = {
  checkoutSessionId?: string;
  paymentIntentId?: string;
  reason: string;
  eventOrderId?: string;
  chaveCheckout?: string;
};

@Injectable()
export class EventosPagamentosService {
  constructor(private readonly database: DatabaseService, @Optional() private readonly cuponsService?: EventosCuponsService, @Optional() private readonly confirmacaoService?: EventosConfirmacaoService) {
    if (!process.env.EVENTOS_QR_SECRET) {
      throw new Error("EVENTOS_QR_SECRET não configurada no ambiente");
    }
  }

  private get db(): Database {
    return this.database.db;
  }

  async reverterUsoPorPedido(orderId: string, motivo: string, db: Database = this.db): Promise<void> {
    await this.cuponsService?.reverterUsoPorPedido(orderId, motivo, db);
  }

  /**
   * Grava o total estornado de uma cobrança do Stripe no pagamento do evento.
   * O valor nunca diminui (GREATEST), pois a tarefa agendada também o grava.
   * Devolve false quando o PaymentIntent não é de um pagamento de evento.
   */
  async registrarEstorno(paymentIntentId: string, estornadoCents: number): Promise<boolean> {
    const linhas = await this.db
      .update(eventoPagamentos)
      .set({
        estornadoCents: sql`GREATEST(${eventoPagamentos.estornadoCents}, ${estornadoCents})`,
        updatedAt: new Date(),
      })
      .where(eq(eventoPagamentos.stripePaymentIntentId, paymentIntentId))
      .returning({ id: eventoPagamentos.id });
    return linhas.length > 0;
  }

  async reverterUsoPorPagamento(paymentIntentId: string, motivo: string, expectedOrderId?: string): Promise<boolean> {
    const executar = async (tx: any): Promise<boolean> => {
      // A referência Stripe identifica o pedido, mas a reversão precisa
      // bloquear o pedido antes do pagamento e do cupom para serializar com a
      // confirmação do gateway.
      const reference = await this.findPayment(tx, undefined, paymentIntentId);
      if (!reference) return false;
      if (expectedOrderId && reference.order.id !== expectedOrderId) return false;

      const lockedOrder = typeof tx?.select === "function"
        ? await this.first(this.lockRows(tx.select().from(eventoPedidos).where(eq(eventoPedidos.id, reference.order.id))))
        : reference.order;
      if (!lockedOrder || (expectedOrderId && lockedOrder.id !== expectedOrderId)) return false;

      if (reference.payment?.id && typeof tx?.select === "function") {
        await this.first(this.lockRows(tx.select().from(eventoPagamentos).where(eq(eventoPagamentos.id, reference.payment.id))));
      }
      await this.reverterUsoPorPedido(lockedOrder.id, motivo, tx);
      return true;
    };
    const transaction = (this.db as any)?.transaction;
    return typeof transaction === "function" ? transaction.call(this.db, executar) : executar(this.db);
  }

  private async first<T>(query: any): Promise<T | undefined> {
    const rows = await query;
    return rows?.[0];
  }

  private lockRows<T>(query: T): T {
    return typeof (query as any)?.for === "function"
      ? (query as any).for("update")
      : query;
  }

  private paymentWhere(checkoutSessionId?: string, paymentIntentId?: string) {
    const predicates = [
      checkoutSessionId
        ? eq(eventoPagamentos.stripeCheckoutSessionId, checkoutSessionId)
        : undefined,
      paymentIntentId
        ? eq(eventoPagamentos.stripePaymentIntentId, paymentIntentId)
        : undefined,
    ].filter(Boolean) as any[];
    if (predicates.length === 0) {
      throw new BadRequestException({
        code: "PAYMENT_REFERENCE_REQUIRED",
        message: "Referência de pagamento obrigatória",
      });
    }
    return predicates.length === 1 ? predicates[0] : and(...predicates);
  }

  private async findPayment(
    db: any,
    checkoutSessionId?: string,
    paymentIntentId?: string,
    eventOrderId?: string,
    chaveCheckout?: string,
  ): Promise<{ payment: any; order: any } | undefined> {
    if (typeof db?.select !== "function") return undefined;
    let row = await this.first<any>(
      db
        .select({ payment: eventoPagamentos, order: eventoPedidos })
        .from(eventoPagamentos)
        .innerJoin(eventoPedidos, eq(eventoPedidos.id, eventoPagamentos.orderId))
        .where(this.paymentWhere(checkoutSessionId, paymentIntentId)),
    );
    if (row && eventOrderId) {
      const directOrder = row.order ?? row.eventoPedidos ?? row;
      if (directOrder.id !== eventOrderId) {
        throw new ConflictException({ code: "PAYMENT_REFERENCE_CONFLICT", message: "Referências do pagamento não correspondem ao pedido de Evento" });
      }
    }
    if (!row && eventOrderId) {
      row = await this.first<any>(
        db
          .select({ payment: eventoPagamentos, order: eventoPedidos })
          .from(eventoPagamentos)
          .innerJoin(eventoPedidos, eq(eventoPedidos.id, eventoPagamentos.orderId))
          .where(eq(eventoPedidos.id, eventOrderId)),
      );
    }
    if (!row) return undefined;
    const payment = row.payment ?? row.eventoPagamentos ?? row;
    const order = row.order ?? row.eventoPedidos ?? row;
    const referenciaPersistida = (checkoutSessionId && payment.stripeCheckoutSessionId === checkoutSessionId)
      || (paymentIntentId && payment.stripePaymentIntentId === paymentIntentId);
    const chaveAtual = payment.preparacaoCheckout?.chaveIdempotencia;
    // Durante a criação, os IDs ainda não existem no banco. Só a metadata da
    // geração atual permite o fallback; webhooks antigos não atingem a nova reserva.
    if (chaveAtual && ((chaveCheckout && chaveCheckout !== chaveAtual) || (!referenciaPersistida && chaveCheckout !== chaveAtual))) return undefined;
    if (eventOrderId && order.id !== eventOrderId) throw new ConflictException({ code: "PAYMENT_REFERENCE_CONFLICT", message: "Referências do pagamento não correspondem ao pedido de Evento" });
    if (eventOrderId && checkoutSessionId && payment.stripeCheckoutSessionId && payment.stripeCheckoutSessionId !== checkoutSessionId) throw new ConflictException({ code: "PAYMENT_REFERENCE_CONFLICT", message: "Checkout Session não corresponde ao pedido de Evento" });
    if (eventOrderId && paymentIntentId && payment.stripePaymentIntentId && payment.stripePaymentIntentId !== paymentIntentId) throw new ConflictException({ code: "PAYMENT_REFERENCE_CONFLICT", message: "PaymentIntent não corresponde ao pedido de Evento" });
    return { payment, order };
  }

  private assertAmount(payment: any, order: any, amountCents: number) {
    const expected = payment.expectedAmountCents ?? order.totalCents;
    if (!Number.isInteger(amountCents) || amountCents !== expected) {
      throw new BadRequestException({
        code: "PAYMENT_AMOUNT_MISMATCH",
        message: "Valor do pagamento divergente do pedido",
      });
    }
  }

  async confirmarCheckout(input: ConfirmarCheckoutInput): Promise<void> {
    const reference = await this.findPayment(
      this.db,
      input.checkoutSessionId,
      input.paymentIntentId,
      input.eventOrderId,
      input.chaveCheckout,
    );
    if (!reference) throw new NotFoundException({ code: "EVENT_ORDER_NOT_FOUND", message: "Pedido de Evento não encontrado" });
    this.assertAmount(reference.payment, reference.order, input.amountCents);

    await this.db.transaction(async (tx: any) => {
      const orderQuery = tx
        .select()
        .from(eventoPedidos)
        .where(eq(eventoPedidos.id, reference.order.id));
      await this.first<any>(this.lockRows(orderQuery));
      const current = await this.findPayment(tx, input.checkoutSessionId, input.paymentIntentId, input.eventOrderId, input.chaveCheckout);
      if (!current) return;
      const payment = current.payment;
      const order = current.order;
      this.assertAmount(payment, order, input.amountCents);

      if (["CONFIRMADO", "USADO"].includes(order.status) && payment.status === "APROVADO") {
        return;
      }
      if (["CANCELADO", "EXPIRADO", "REEMBOLSADO"].includes(order.status)) {
        throw new BadRequestException({ code: "EVENT_ORDER_NOT_PAYABLE", message: "Pedido de Evento não pode ser confirmado" });
      }

      const items = typeof tx.select === "function"
        ? await tx.select().from(eventoItensPedido).where(eq(eventoItensPedido.orderId, order.id))
        : [];
      const itensOrdenados = [...items].sort((left: any, right: any) => String(left.inventorySeatId).localeCompare(String(right.inventorySeatId)) || String(left.id).localeCompare(String(right.id)));

      // A confirmação segue a mesma ordem da liberação: pedido, inventário,
      // reserva e só então pagamento. Os SELECT ... FOR UPDATE ficam mantidos
      // até o fim da transação e impedem deadlocks cruzados.
      for (const item of itensOrdenados) {
        const inventoryQuery = tx
          .select()
          .from(eventoInventarioAssentos)
          .where(eq(eventoInventarioAssentos.id, item.inventorySeatId));
        await this.first<any>(this.lockRows(inventoryQuery));
        const reservationQuery = tx
          .select()
          .from(eventoReservas)
          .where(and(eq(eventoReservas.orderId, order.id), eq(eventoReservas.inventorySeatId, item.inventorySeatId), eq(eventoReservas.status, "ATIVA")));
        await this.first<any>(this.lockRows(reservationQuery));
      }
      const paymentQuery = tx
        .select()
        .from(eventoPagamentos)
        .where(eq(eventoPagamentos.id, payment.id));
      await this.first<any>(this.lockRows(paymentQuery));

      const staleAt = new Date(Date.now() - 5 * 60_000);
      const transition = typeof tx.update === "function"
        ? await tx.update(eventoPagamentos).set({ status: "PROCESSANDO", updatedAt: new Date() }).where(and(eq(eventoPagamentos.id, payment.id), or(eq(eventoPagamentos.status, "PENDENTE"), and(eq(eventoPagamentos.status, "PROCESSANDO"), lte(eventoPagamentos.updatedAt, staleAt))))).returning()
        : [];
      if (!this.changed(transition)) {
        const latest = (await this.findPayment(tx, input.checkoutSessionId, input.paymentIntentId, input.eventOrderId, input.chaveCheckout)) ?? current;
        if (["CONFIRMADO", "USADO"].includes(latest.order.status) && latest.payment.status === "APROVADO") return;
        throw new ConflictException({ code: "PAYMENT_IN_PROGRESS", message: "Pagamento de Evento em processamento" });
      }

      const confirmacao = this.confirmacaoService ?? new EventosConfirmacaoService(this.cuponsService);
      (tx as any).__eventosLocksHeld = true;
      (tx as any).__eventosConfirmacaoMetadata = {
        checkoutSessionId: input.checkoutSessionId || payment.stripeCheckoutSessionId || null,
        paymentIntentId: input.paymentIntentId || payment.stripePaymentIntentId || null,
        amountCents: input.amountCents,
      };
      await confirmacao.confirmarPedido(order.id, "STRIPE", tx);
      if (typeof tx.update === "function") {
        await tx.update(eventoPagamentos).set({ status: "APROVADO", method: input.method ?? payment.method ?? "card", receivedAmountCents: input.amountCents, stripeCheckoutSessionId: input.checkoutSessionId || payment.stripeCheckoutSessionId, stripePaymentIntentId: input.paymentIntentId || payment.stripePaymentIntentId, processedAt: new Date(), updatedAt: new Date() }).where(eq(eventoPagamentos.id, payment.id)).returning();
      }
    });
  }

  private changed(result: any): boolean {
    if (Array.isArray(result)) return result.length === 1;
    if (typeof result?.rowCount === "number") return result.rowCount === 1;
    return false;
  }

  async falharCheckout(input: FalharCheckoutInput): Promise<void> {
    const reference = await this.findPayment(this.db, input.checkoutSessionId, input.paymentIntentId, input.eventOrderId, input.chaveCheckout);
    if (!reference) return;

    await this.db.transaction(async (tx: any) => {
      const lockedOrder = typeof tx.select === "function"
        ? await this.first(this.lockRows(tx.select().from(eventoPedidos).where(eq(eventoPedidos.id, reference.order.id))))
        : undefined;
      const current = await this.findPayment(tx, input.checkoutSessionId, input.paymentIntentId, input.eventOrderId, input.chaveCheckout);
      if (!current) return;
      const payment = current.payment;
      const order = lockedOrder ?? current.order;
      if (["CONFIRMADO", "USADO"].includes(order.status) && payment.status === "APROVADO") return;

      const reservations = typeof tx.select === "function"
        ? await tx.select().from(eventoReservas).where(and(eq(eventoReservas.orderId, order.id), eq(eventoReservas.status, "ATIVA")))
        : [];
      const reservasOrdenadas = [...reservations].sort((left: any, right: any) => String(left.inventorySeatId).localeCompare(String(right.inventorySeatId)) || String(left.id).localeCompare(String(right.id)));
      for (const reservation of reservasOrdenadas) {
        await this.first(this.lockRows(tx.select().from(eventoInventarioAssentos).where(eq(eventoInventarioAssentos.id, reservation.inventorySeatId))));
        await this.first(this.lockRows(tx.select().from(eventoReservas).where(eq(eventoReservas.id, reservation.id))));
      }
      const lockedPayment = typeof tx.select === "function"
        ? await this.first(this.lockRows(tx.select().from(eventoPagamentos).where(eq(eventoPagamentos.id, payment.id))))
        : undefined;
      const paymentToUpdate = lockedPayment ?? payment;
      for (const reservation of reservasOrdenadas) {
        const released = await tx.update(eventoInventarioAssentos).set({ status: "DISPONIVEL", reservationExpiresAt: null, reservedByOrderId: null, updatedAt: new Date() }).where(and(eq(eventoInventarioAssentos.id, reservation.inventorySeatId), eq(eventoInventarioAssentos.status, "RESERVADO"), eq(eventoInventarioAssentos.reservedByOrderId, order.id))).returning();
        if (!this.changed(released)) throw new ConflictException({ code: "SEAT_STATE_CHANGED", message: "Estado do assento mudou durante a falha" });
        const releasedReservation = await tx.update(eventoReservas).set({ status: "LIBERADA", releasedAt: new Date(), updatedAt: new Date() }).where(and(eq(eventoReservas.id, reservation.id), eq(eventoReservas.status, "ATIVA"))).returning();
        if (!this.changed(releasedReservation)) throw new ConflictException({ code: "RESERVATION_STATE_CHANGED", message: "Estado da reserva mudou durante a falha" });
      }
      if (typeof tx.update === "function") {
        await tx.update(eventoPagamentos).set({ status: input.reason.toLowerCase().includes("expir") ? "EXPIRADO" : "RECUSADO", processedAt: new Date(), updatedAt: new Date() }).where(eq(eventoPagamentos.id, paymentToUpdate.id)).returning();
        await tx.update(eventoPedidos).set({ status: "CANCELADO", cancelledAt: new Date(), cancellationReason: input.reason, updatedAt: new Date() }).where(and(eq(eventoPedidos.id, order.id), eq(eventoPedidos.status, order.status))).returning();
      }
      if (typeof tx.insert === "function" && order.eventId && payment.id) {
        await tx.insert(eventoAuditorias).values({ eventId: order.eventId, action: "CANCELADO", resourceType: "pagamento", resourceId: payment.id, reason: "checkout_failed" });
      }
      if (this.cuponsService) await this.cuponsService.liberarRetencao(order.id, "falha_gateway", tx);
    });
  }
}
