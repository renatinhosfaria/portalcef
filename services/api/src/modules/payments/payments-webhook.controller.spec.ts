import { PaymentsWebhookController } from "./payments-webhook.controller";

describe("PaymentsWebhookController - Eventos", () => {
  it("encaminha checkout de Evento pela metadata sem tocar no fluxo da loja", async () => {
    const eventosPagamentos = {
      confirmarCheckout: jest.fn().mockResolvedValue(undefined),
    };
    const loja = { confirmStripePayment: jest.fn() };
    const controller = new PaymentsWebhookController(
      { get: jest.fn().mockReturnValue("whsec_test") } as any,
      { getStripeClient: jest.fn() } as any,
      loja as any,
      eventosPagamentos as any,
    );

    await (controller as any).handleCheckoutSessionCompleted({
      id: "cs_evento_1",
      metadata: { eventOrderId: "pedido-evento-1", orderNumber: "EVT123456789", eventCheckoutKey: "geracao-checkout" },
      payment_status: "paid",
      amount_total: 1_000,
      payment_intent: "pi_evento_1",
    });

    expect(eventosPagamentos.confirmarCheckout).toHaveBeenCalledWith({
      checkoutSessionId: "cs_evento_1",
      paymentIntentId: "pi_evento_1",
      amountCents: 1_000,
      eventOrderId: "pedido-evento-1",
      chaveCheckout: "geracao-checkout",
    });
    expect(loja.confirmStripePayment).not.toHaveBeenCalled();
  });

  it("encaminha PaymentIntent sem paymentIntent persistido usando eventOrderId", async () => {
    const eventosPagamentos = { confirmarCheckout: jest.fn().mockResolvedValue(undefined) };
    const controller = new PaymentsWebhookController(
      { get: jest.fn().mockReturnValue("whsec_test") } as any,
      { getStripeClient: jest.fn() } as any,
      { confirmStripePayment: jest.fn() } as any,
      eventosPagamentos as any,
    );

    await (controller as any).handlePaymentSucceeded({ id: "pi_novo", amount: 1_000, metadata: { eventOrderId: "pedido-evento-1" }, payment_method_types: ["card"] });

    expect(eventosPagamentos.confirmarCheckout).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: "pi_novo", eventOrderId: "pedido-evento-1" }));
  });

  it("mantém a reserva em falha transitória e só encerra no cancelamento terminal", async () => {
    const eventosPagamentos = { falharCheckout: jest.fn().mockResolvedValue(undefined) };
    const controller = new PaymentsWebhookController(
      { get: jest.fn().mockReturnValue("whsec_test") } as any,
      { getStripeClient: jest.fn() } as any,
      { failStripePayment: jest.fn() } as any,
      eventosPagamentos as any,
    );
    const paymentIntent = { id: "pi-falha", metadata: { eventOrderId: "pedido-evento-1" }, last_payment_error: { message: "recusado" } };
    await (controller as any).handlePaymentFailed(paymentIntent);
    expect(eventosPagamentos.falharCheckout).not.toHaveBeenCalled();
    await (controller as any).handlePaymentCanceled(paymentIntent);
    expect(eventosPagamentos.falharCheckout).toHaveBeenCalledTimes(1);
    expect(eventosPagamentos.falharCheckout).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: "pi-falha", eventOrderId: "pedido-evento-1" }));
  });

  it("permite retry do mesmo pedido após payment_intent.payment_failed", async () => {
    const eventosPagamentos = {
      falharCheckout: jest.fn(),
      confirmarCheckout: jest.fn().mockResolvedValue(undefined),
    };
    const controller = new PaymentsWebhookController(
      { get: jest.fn().mockReturnValue("whsec_test") } as any,
      { getStripeClient: jest.fn() } as any,
      { failStripePayment: jest.fn() } as any,
      eventosPagamentos as any,
    );
    const paymentIntent = { id: "pi-retry", amount: 1_000, metadata: { eventOrderId: "pedido-evento-1" }, last_payment_error: { message: "recusado" }, payment_method_types: ["card"] };

    await (controller as any).handlePaymentFailed(paymentIntent);
    await (controller as any).handlePaymentSucceeded({ ...paymentIntent, id: "pi-retry-2" });

    expect(eventosPagamentos.falharCheckout).not.toHaveBeenCalled();
    expect(eventosPagamentos.confirmarCheckout).toHaveBeenCalledWith(expect.objectContaining({ eventOrderId: "pedido-evento-1", amountCents: 1_000 }));
  });

  it("reverte cupom de pedido de Evento em charge.refunded sem tocar na loja", async () => {
    const eventosPagamentos = {
      registrarEstorno: jest.fn().mockResolvedValue(true),
      reverterUsoPorPagamento: jest.fn().mockResolvedValue(true),
    };
    const loja = { reconcileStripeRefund: jest.fn().mockResolvedValue(undefined) };
    const controller = new PaymentsWebhookController(
      { get: jest.fn().mockReturnValue("whsec_test") } as any,
      {} as any,
      loja as any,
      eventosPagamentos as any,
    );

    await (controller as any).handleChargeRefunded({
      id: "ch_evento",
      amount_refunded: 1000,
      payment_intent: "pi_evento",
      metadata: { eventOrderId: "pedido-evento-1" },
    });

    expect(eventosPagamentos.registrarEstorno).toHaveBeenCalledWith("pi_evento", 1000);
    expect(eventosPagamentos.registrarEstorno.mock.invocationCallOrder[0]).toBeLessThan(
      eventosPagamentos.reverterUsoPorPagamento.mock.invocationCallOrder[0],
    );
    expect(eventosPagamentos.reverterUsoPorPagamento).toHaveBeenCalledWith(
      "pi_evento",
      "charge.refunded",
      "pedido-evento-1",
    );
    expect(loja.reconcileStripeRefund).not.toHaveBeenCalled();
  });

  it("reconcilia a loja quando metadata e PaymentIntent de Evento entram em conflito", async () => {
    const eventosPagamentos = {
      registrarEstorno: jest.fn().mockResolvedValue(false),
      reverterUsoPorPagamento: jest.fn().mockResolvedValue(false),
    };
    const loja = { reconcileStripeRefund: jest.fn().mockResolvedValue(undefined) };
    const controller = new PaymentsWebhookController(
      { get: jest.fn().mockReturnValue("whsec_test") } as any,
      {} as any,
      loja as any,
      eventosPagamentos as any,
    );

    await (controller as any).handleChargeRefunded({
      id: "ch_conflito",
      amount_refunded: 1000,
      payment_intent: "pi_loja",
      metadata: { eventOrderId: "pedido-evento-errado" },
    });

    expect(eventosPagamentos.reverterUsoPorPagamento).toHaveBeenCalledWith(
      "pi_loja",
      "charge.refunded",
      "pedido-evento-errado",
    );
    expect(eventosPagamentos.registrarEstorno).toHaveBeenCalledWith("pi_loja", 1000);
    expect(loja.reconcileStripeRefund).toHaveBeenCalledWith({
      paymentIntentId: "pi_loja",
      stripeRefundId: "ch_conflito",
      amount: 1000,
    });
  });

  it("identifica reembolso de Evento pelo PaymentIntent quando a charge não traz metadata", async () => {
    const eventosPagamentos = {
      reverterUsoPorPagamento: jest.fn().mockResolvedValue(true),
    };
    const loja = { reconcileStripeRefund: jest.fn().mockResolvedValue(undefined) };
    const controller = new PaymentsWebhookController(
      { get: jest.fn().mockReturnValue("whsec_test") } as any,
      {} as any,
      loja as any,
      eventosPagamentos as any,
    );

    await (controller as any).handleChargeRefunded({
      id: "ch_evento_2",
      amount_refunded: 1000,
      payment_intent: "pi_evento_2",
    });

    expect(eventosPagamentos.reverterUsoPorPagamento).toHaveBeenCalledWith(
      "pi_evento_2",
      "charge.refunded",
      undefined,
    );
    expect(loja.reconcileStripeRefund).not.toHaveBeenCalled();
  });

  it("falha explicitamente se o provider obrigatório estiver ausente", async () => {
    const controller = new PaymentsWebhookController(
      { get: jest.fn().mockReturnValue("whsec_test") } as any,
      { getStripeClient: jest.fn() } as any,
      { confirmStripePayment: jest.fn() } as any,
    );

    await expect((controller as any).handleCheckoutSessionCompleted({ id: "cs_evento_1", metadata: { eventOrderId: "pedido-evento-1" }, payment_status: "paid", amount_total: 1_000, payment_intent: "pi_evento_1" })).rejects.toMatchObject({ response: { code: "EVENTOS_PAYMENTS_PROVIDER_UNAVAILABLE" } });
  });
});
