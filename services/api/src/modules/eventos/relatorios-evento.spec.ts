import { montarRelatorioFinanceiro, montarRelatorioVendas, type DadosRelatorioEvento } from "./relatorios-evento";

const AGORA = new Date("2026-12-03T15:00:00Z");

function cenario(): DadosRelatorioEvento {
  const pedido = (id: string, sessionId: string, origin: string, status: string, totalCents: number, extra: Partial<DadosRelatorioEvento["pedidos"][number]> = {}) => ({
    id, orderNumber: id, sessionId, origin, status, totalCents, offerDiscountCents: 0, couponDiscountCents: 0, appliedCouponId: null, ...extra,
  });
  return {
    evento: { id: "ev-1", titulo: "Espetáculo de Natal" },
    sessoes: [
      { id: "S2", startsAt: new Date("2026-12-08T22:00:00Z"), status: "PUBLICADA" },
      { id: "S1", startsAt: new Date("2026-12-07T22:00:00Z"), status: "PUBLICADA" },
    ],
    inventario: [
      { sessionId: "S1", status: "VENDIDO", quantidade: 4 },
      { sessionId: "S1", status: "BLOQUEADO", quantidade: 1 },
      { sessionId: "S1", status: "RESERVADO", quantidade: 1 },
      { sessionId: "S1", status: "DISPONIVEL", quantidade: 1 },
      { sessionId: "S2", status: "VENDIDO", quantidade: 2 },
      { sessionId: "S2", status: "DISPONIVEL", quantidade: 3 },
      { sessionId: "S2", status: "LIBERADO", quantidade: 1 },
    ],
    pedidos: [
      pedido("P1", "S1", "VENDA", "CONFIRMADO", 4500),
      pedido("P2", "S1", "VENDA", "USADO", 7200, { couponDiscountCents: 800, appliedCouponId: "C1" }),
      pedido("P3", "S2", "VENDA", "CONFIRMADO", 0, { couponDiscountCents: 4500, appliedCouponId: "C1" }),
      pedido("P4", "S2", "CORTESIA", "CONFIRMADO", 0),
      pedido("P5", "S2", "VENDA", "EXPIRADO", 4500),
      pedido("P6", "S1", "VENDA", "CONFIRMADO", 4500, { offerDiscountCents: 500 }),
    ],
    itens: [
      { orderId: "P1", ticketTypeId: "inteira", totalPriceCents: 4500 },
      { orderId: "P2", ticketTypeId: "combo", totalPriceCents: 3600 },
      { orderId: "P2", ticketTypeId: "combo", totalPriceCents: 3600 },
      { orderId: "P3", ticketTypeId: "inteira", totalPriceCents: 0 },
      { orderId: "P4", ticketTypeId: "cortesia", totalPriceCents: 0 },
      { orderId: "P5", ticketTypeId: "inteira", totalPriceCents: 4500 },
      { orderId: "P6", ticketTypeId: "inteira", totalPriceCents: 4500 },
    ],
    ingressos: [
      { orderId: "P1", ticketTypeId: "inteira", status: "EMITIDO" },
      { orderId: "P2", ticketTypeId: "combo", status: "USADO" },
      { orderId: "P2", ticketTypeId: "combo", status: "EMITIDO" },
      { orderId: "P3", ticketTypeId: "inteira", status: "EMITIDO" },
      { orderId: "P4", ticketTypeId: "cortesia", status: "EMITIDO" },
      { orderId: "P6", ticketTypeId: "inteira", status: "REEMITIDO" },
      { orderId: "P6", ticketTypeId: "inteira", status: "EMITIDO" },
    ],
    pagamentos: [
      { orderId: "P1", method: "card", taxaStripeCents: 249, estornadoCents: 0, taxaSincronizadaEm: new Date("2026-12-03T14:00:00Z") },
      { orderId: "P2", method: "pix", taxaStripeCents: null, estornadoCents: 0, taxaSincronizadaEm: null },
      { orderId: "P6", method: "card", taxaStripeCents: 230, estornadoCents: 4500, taxaSincronizadaEm: new Date("2026-12-03T14:00:00Z") },
    ],
    tiposIngresso: [
      { id: "inteira", nome: "Inteira", lugaresPorPacote: 1 },
      { id: "combo", nome: "Combo 2", lugaresPorPacote: 2 },
      { id: "cortesia", nome: "Cortesia", lugaresPorPacote: 1 },
    ],
    cupons: [{ id: "C1", codigo: "AMIGO10", nome: null }],
  };
}

describe("montarRelatorioVendas", () => {
  it("monta o relatório de vendas do cenário", () => {
    const r = montarRelatorioVendas(cenario(), AGORA);
    expect(r).toMatchObject({ eventId: "ev-1", titulo: "Espetáculo de Natal", geradoEm: "2026-12-03T15:00:00.000Z" });
    expect(r.resumo).toEqual({ pedidosPagos: 4, ingressosVendidos: 5, cortesias: 1, lugaresAVenda: 12, lugaresLivres: 5, ocupacao: 0.5, entraram: 1, presenca: 1 / 6 });
    expect(r.sessoes.map((s) => s.sessionId)).toEqual(["S1", "S2"]);
    expect(r.sessoes[0]).toMatchObject({ startsAt: "2026-12-07T22:00:00.000Z", lugaresAVenda: 6, vendidos: 4, cortesias: 0, bloqueados: 1, emReserva: 1, livres: 1, entraram: 1, presenca: 0.25 });
    expect(r.sessoes[0].ocupacao).toBeCloseTo(4 / 6);
    expect(r.sessoes[1]).toMatchObject({ lugaresAVenda: 6, vendidos: 1, cortesias: 1, bloqueados: 0, emReserva: 0, livres: 4, entraram: 0, presenca: 0 });
    expect(r.tiposIngresso).toEqual([
      { ticketTypeId: "combo", nome: "Combo 2", lugaresPorPacote: 2, ingressos: 2, pacotes: 1, valorPagoCents: 7200 },
      { ticketTypeId: "inteira", nome: "Inteira", lugaresPorPacote: 1, ingressos: 3, pacotes: null, valorPagoCents: 9000 },
    ]);
    expect(r.cupons).toEqual([{ cupomId: "C1", codigo: "AMIGO10", nome: null, pedidos: 2, ingressos: 3, descontoCents: 5300 }]);
    expect(r.descontoQuantidadeAntigo).toEqual({ pedidos: 1, descontoCents: 500 });
  });

  it("conta como entrada o ingresso usado de venda e de cortesia, e não o emitido", () => {
    const dados = cenario();
    dados.ingressos.find((i) => i.orderId === "P4")!.status = "USADO"; // cortesia em S2
    const r = montarRelatorioVendas(dados, AGORA);
    expect(r.sessoes[1]).toMatchObject({ vendidos: 1, cortesias: 1, entraram: 1, presenca: 0.5 });
    expect(r.resumo).toMatchObject({ entraram: 2, presenca: 2 / 6 });
  });

  it("ingressos reemitidos, revogados e cancelados não entram na conta das entradas", () => {
    const dados = cenario();
    dados.ingressos.push(
      { orderId: "P1", ticketTypeId: "inteira", status: "REVOGADO" },
      { orderId: "P1", ticketTypeId: "inteira", status: "CANCELADO" },
    );
    const r = montarRelatorioVendas(dados, AGORA);
    expect(r.sessoes[0]).toMatchObject({ vendidos: 4, entraram: 1, presenca: 0.25 });
  });

  it("ingresso usado de pedido não pago não conta como entrada", () => {
    const dados = cenario();
    dados.ingressos.push({ orderId: "P5", ticketTypeId: "inteira", status: "USADO" }); // P5 está EXPIRADO, em S2
    const r = montarRelatorioVendas(dados, AGORA);
    expect(r.sessoes[1]).toMatchObject({ vendidos: 1, cortesias: 1, entraram: 0, presenca: 0 });
    expect(r.resumo).toMatchObject({ entraram: 1, presenca: 1 / 6 });
  });

  it("pedido NO_SHOW conta como pago", () => {
    const dados = cenario();
    dados.pedidos[0].status = "NO_SHOW";
    expect(montarRelatorioVendas(dados, AGORA).resumo.pedidosPagos).toBe(4);
  });

  it("sessões canceladas e em rascunho ficam fora dos lugares à venda e da ocupação", () => {
    const dados = cenario();
    dados.sessoes[0].status = "ESGOTADA";
    dados.sessoes[1].status = "ENCERRADA";
    dados.sessoes.push(
      { id: "S3", startsAt: new Date("2026-12-09T22:00:00Z"), status: "CANCELADA" },
      { id: "S4", startsAt: new Date("2026-12-10T22:00:00Z"), status: "RASCUNHO" },
    );
    dados.inventario.push(
      { sessionId: "S3", status: "VENDIDO", quantidade: 1 },
      { sessionId: "S3", status: "DISPONIVEL", quantidade: 5 },
      { sessionId: "S3", status: "BLOQUEADO", quantidade: 2 },
      { sessionId: "S4", status: "DISPONIVEL", quantidade: 8 },
      { sessionId: "S4", status: "RESERVADO", quantidade: 1 },
    );
    dados.pedidos.push({ id: "P7", orderNumber: "P7", sessionId: "S3", origin: "VENDA", status: "CONFIRMADO", totalCents: 4500, offerDiscountCents: 0, couponDiscountCents: 0, appliedCouponId: null });
    dados.itens.push({ orderId: "P7", ticketTypeId: "inteira", totalPriceCents: 4500 });
    dados.ingressos.push({ orderId: "P7", ticketTypeId: "inteira", status: "EMITIDO" });

    const r = montarRelatorioVendas(dados, AGORA);
    expect(r.resumo).toEqual({ pedidosPagos: 5, ingressosVendidos: 6, cortesias: 1, lugaresAVenda: 12, lugaresLivres: 5, ocupacao: 0.5, entraram: 1, presenca: 1 / 7 });
    expect(r.sessoes.map((s) => s.sessionId)).toEqual(["S1", "S2", "S3", "S4"]);
    expect(r.sessoes[2]).toEqual({ sessionId: "S3", startsAt: "2026-12-09T22:00:00.000Z", lugaresAVenda: 0, vendidos: 1, cortesias: 0, bloqueados: 0, emReserva: 0, livres: 0, ocupacao: 0, entraram: 0, presenca: 0 });
    expect(r.sessoes[3]).toEqual({ sessionId: "S4", startsAt: "2026-12-10T22:00:00.000Z", lugaresAVenda: 0, vendidos: 0, cortesias: 0, bloqueados: 0, emReserva: 0, livres: 0, ocupacao: 0, entraram: 0, presenca: 0 });
  });

  it("evento sem vendas e com sessão sem inventário", () => {
    const dados: DadosRelatorioEvento = {
      evento: { id: "ev-2", titulo: "Vazio" },
      sessoes: [{ id: "S1", startsAt: new Date("2026-12-07T22:00:00Z"), status: "PUBLICADA" }],
      inventario: [], pedidos: [], itens: [], ingressos: [], pagamentos: [], tiposIngresso: [], cupons: [],
    };
    const r = montarRelatorioVendas(dados, AGORA);
    expect(r.resumo).toEqual({ pedidosPagos: 0, ingressosVendidos: 0, cortesias: 0, lugaresAVenda: 0, lugaresLivres: 0, ocupacao: 0, entraram: 0, presenca: 0 });
    expect(r.sessoes).toHaveLength(1);
    expect(r.sessoes[0].ocupacao).toBe(0);
    expect(r.tiposIngresso).toEqual([]);
    expect(r.cupons).toEqual([]);
    expect(r.descontoQuantidadeAntigo).toBeNull();
    for (const ocupacao of [r.resumo.ocupacao, ...r.sessoes.map((s) => s.ocupacao)]) expect(Number.isFinite(ocupacao)).toBe(true);
    for (const presenca of [r.resumo.presenca, ...r.sessoes.map((s) => s.presenca)]) expect(presenca).toBe(0);

    const f = montarRelatorioFinanceiro(dados, AGORA);
    expect(f.resumo).toEqual({ valorTabelaCents: 0, descontoQuantidadeCents: 0, descontoCuponsCents: 0, receitaCents: 0, estornosCents: 0, taxasCents: 0, liquidoCents: 0, liquidoProvisorio: false });
    expect(f.formasPagamento).toEqual([]);
    expect(f.sessoes).toEqual([{ sessionId: "S1", startsAt: "2026-12-07T22:00:00.000Z", receitaCents: 0, taxasCents: 0, estornosCents: 0, liquidoCents: 0 }]);
    expect(f.avisos).toEqual({ taxaEmApuracao: null, estornadosComIngressosValidos: [] });
  });
});

describe("montarRelatorioFinanceiro", () => {
  it("monta o relatório financeiro do cenário", () => {
    const r = montarRelatorioFinanceiro(cenario(), AGORA);
    expect(r.resumo).toEqual({ valorTabelaCents: 22000, descontoQuantidadeCents: 500, descontoCuponsCents: 5300, receitaCents: 16200, estornosCents: 4500, taxasCents: 479, liquidoCents: 11221, liquidoProvisorio: true });
    expect(r.formasPagamento).toEqual([
      { forma: "PIX", pedidos: 1, receitaCents: 7200, taxasCents: 0, estornosCents: 0, liquidoCents: 7200 },
      { forma: "CARTAO", pedidos: 2, receitaCents: 9000, taxasCents: 479, estornosCents: 4500, liquidoCents: 4021 },
      { forma: "SEM_COBRANCA", pedidos: 1, receitaCents: 0, taxasCents: 0, estornosCents: 0, liquidoCents: 0 },
    ]);
    expect(r.sessoes).toEqual([
      { sessionId: "S1", startsAt: "2026-12-07T22:00:00.000Z", receitaCents: 16200, taxasCents: 479, estornosCents: 4500, liquidoCents: 11221 },
      { sessionId: "S2", startsAt: "2026-12-08T22:00:00.000Z", receitaCents: 0, taxasCents: 0, estornosCents: 0, liquidoCents: 0 },
    ]);
    expect(r.avisos).toEqual({ taxaEmApuracao: { pagamentos: 1, receitaCents: 7200 }, estornadosComIngressosValidos: [{ orderNumber: "P6", sessionStartsAt: "2026-12-07T22:00:00.000Z", estornadoCents: 4500 }] });
  });

  it("a soma do valor pago por tipo é igual à receita", () => {
    const dados = cenario();
    const soma = montarRelatorioVendas(dados, AGORA).tiposIngresso.reduce((total, tipo) => total + tipo.valorPagoCents, 0);
    expect(soma).toBe(montarRelatorioFinanceiro(dados, AGORA).resumo.receitaCents);
  });

  it("pedido pago com valor e sem pagamento aprovado cai em Sem pagamento registrado", () => {
    const dados = cenario();
    dados.pagamentos = dados.pagamentos.filter((p) => p.orderId !== "P1");
    const linha = montarRelatorioFinanceiro(dados, AGORA).formasPagamento.find((f) => f.forma === "SEM_PAGAMENTO_REGISTRADO");
    expect(linha).toMatchObject({ pedidos: 1, receitaCents: 4500 });
  });

  it("sem taxa pendente o líquido não é provisório", () => {
    const dados = cenario();
    dados.pagamentos[1] = { orderId: "P2", method: "pix", taxaStripeCents: 300, estornadoCents: 0, taxaSincronizadaEm: new Date("2026-12-03T14:00:00Z") };
    const r = montarRelatorioFinanceiro(dados, AGORA);
    expect(r.resumo.liquidoProvisorio).toBe(false);
    expect(r.avisos.taxaEmApuracao).toBeNull();
    expect(r.resumo.taxasCents).toBe(779);
  });
});
