import { montarIngressosDoPedido, montarPedidoComIngressos } from "./montar-pedido-ingressos";

function dbComLinhas(linhas: unknown[]) {
  const cadeia: any = {};
  for (const metodo of ["select", "from", "innerJoin", "where"]) cadeia[metodo] = jest.fn(() => cadeia);
  cadeia.then = (resolve: (valor: unknown[]) => unknown) => Promise.resolve(linhas).then(resolve);
  return cadeia;
}

describe("montarIngressosDoPedido", () => {
  it("devolve os dados públicos de cada ingresso do pedido", async () => {
    const db = dbComLinhas([{
      ticket: { numero: "ING-1", qrPayload: "evento:abc", status: "EMITIDO" },
      item: { ticketTypeName: "Inteira", unitPriceCents: 4500, totalPriceCents: 4500 },
      inventory: {},
      seat: { rowLabel: "B", seatNumber: "7" },
      ticketType: { name: "Inteira" },
      participant: { fullName: "Maria Souza" },
    }]);

    await expect(montarIngressosDoPedido(db, "pedido-1")).resolves.toEqual([
      { numero: "ING-1", qrPayload: "evento:abc", rowLabel: "B", seatNumber: "7", ticketTypeName: "Inteira", participantName: "Maria Souza", status: "EMITIDO", priceCents: 4500 },
    ]);
  });

  it("usa o valor pago pelo lugar, com desconto e rateio de pacote", async () => {
    const db = dbComLinhas([
      { ticket: { numero: "COMBO001" }, item: { unitPriceCents: 3800, totalPriceCents: 3800, pricingEvidence: { pacote: { nomeTipo: "Combo 10 ingressos" } } }, seat: {}, ticketType: {}, participant: {} },
      { ticket: { numero: "CUPOM001" }, item: { unitPriceCents: 4050, totalPriceCents: 4050, pricingEvidence: { baseUnitPriceCents: 4500 } }, seat: {}, ticketType: {}, participant: {} },
      { ticket: { numero: "CORTES01" }, item: { unitPriceCents: 0, totalPriceCents: 0 }, seat: {}, ticketType: {}, participant: {} },
    ]);

    const ingressos = await montarIngressosDoPedido(db, "pedido-1");

    expect(ingressos.map((ingresso) => ingresso.priceCents)).toEqual([3800, 4050, 0]);
  });
});


it.each([true, false])("mantém nome histórico de pacote quando presente (%s)", async (historico) => {
  const linhas = [{ ticket: { numero: "TEST1234", qrPayload: "qr-individual", status: "EMITIDO" }, item: { pricingEvidence: historico ? { pacote: { nomeTipo: "Combo histórico" } } : {} }, seat: { rowLabel: "A", seatNumber: "1" }, ticketType: { name: "Nome atual" }, participant: { fullName: "Pessoa Teste" } }];
  const consulta: any = { from: () => consulta, innerJoin: () => consulta, where: async () => linhas };
  const resultado = await montarIngressosDoPedido({ select: () => consulta }, "pedido");
  expect(resultado[0]).toMatchObject({ numero: "TEST1234", qrPayload: "qr-individual", ticketTypeName: historico ? "Combo histórico" : "Nome atual", participantName: "Pessoa Teste" });
});

// Banco falso: a primeira consulta devolve os itens (com orderBy encadeável) e a segunda os ingressos.
function bancoFalso() {
  const item = { ticketTypeId: "tipo-1", unitPriceCents: 2000, totalPriceCents: 1500, pricingEvidence: { participantIndex: 0 } };
  const itens = [{ item, inventory: { seatId: "assento-1" }, seat: { rowLabel: "A", seatNumber: "12" }, ticket: { name: "Inteira" } }];
  const ingressos = [{
    ticket: { numero: "ABCD2345", qrPayload: "evento:ABCD2345", status: "EMITIDO" },
    item,
    inventory: { rowLabel: "A", seatNumber: "12" },
    seat: { rowLabel: "A", seatNumber: "12" },
    ticketType: { name: "Inteira" },
    participant: { fullName: "Aluno Teste" },
  }];
  let chamada = 0;
  const db: any = {
    consultas: 0,
    select: () => {
      const atual = chamada++;
      db.consultas = chamada;
      const resultado = atual === 0 ? itens : ingressos;
      const cadeia: any = {
        from: () => cadeia,
        innerJoin: () => cadeia,
        leftJoin: () => cadeia,
        where: () => cadeia,
        orderBy: async () => resultado,
        then: (resolve: any, reject: any) => Promise.resolve(resultado).then(resolve, reject),
      };
      return cadeia;
    },
  };
  return db;
}

function pedido(sobrescritas: any = {}): any {
  return {
    id: "pedido-1",
    orderNumber: "ABC123DEF456",
    status: "CONFIRMADO",
    buyerName: "Maria Responsável",
    totalCents: 1200,
    subtotalCents: 1500,
    discountCents: 300,
    offerDiscountCents: 0,
    couponDiscountCents: 300,
    couponSnapshot: { codigo: "ESSENCIA20", tipo: "PERCENTUAL" },
    expiresAt: null,
    sessionId: "sessao-1",
    event: { title: "Festival", slug: "festival", imageUrl: null, status: "PAUSADO", classificacaoEtaria: "LIVRE" },
    session: { id: "sessao-1", status: "ENCERRADA", startsAt: new Date("2026-12-01T10:00:00Z"), endsAt: new Date("2026-12-01T12:00:00Z") },
    location: { name: "Auditório Central" },
    ...sobrescritas,
  };
}

describe("montarPedidoComIngressos", () => {
  it("monta o pedido de um evento pausado com oferta, cupom e valor pago", async () => {
    const order = pedido();
    const resultado = await montarPedidoComIngressos(bancoFalso(), order);

    expect(resultado.orderNumber).toBe("ABC123DEF456");
    expect(resultado.appliedCoupon).toEqual(order.couponSnapshot);
    expect(resultado.couponDiscountCents).toBe(300);
    expect(resultado.buyerName).toBe("Maria Responsável");
    expect(resultado.event.locationName).toBe("Auditório Central");
    expect(resultado.tickets).toHaveLength(1);
    expect(resultado.tickets[0]?.priceCents).toBe(1500);
  });

  it("não devolve ingressos de pedido não pago", async () => {
    const db = bancoFalso();
    const resultado = await montarPedidoComIngressos(db, pedido({ status: "RESERVADO" }));

    expect(resultado.tickets).toEqual([]);
    expect(db.consultas).toBe(1);
  });
});
