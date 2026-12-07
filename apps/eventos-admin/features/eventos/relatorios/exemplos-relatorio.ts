import type { RelatorioFinanceiroEvento, RelatorioVendasEvento } from "@essencia/shared/types";

const S1 = "2026-12-07T22:00:00.000Z";
const S2 = "2026-12-08T22:00:00.000Z";
const CABECALHO = { eventId: "ev-1", titulo: "Espetáculo de Natal", geradoEm: "2026-12-04T01:30:00.000Z" };

/** Resposta de exemplo da API de vendas (cenário da Tarefa 5), usada nos testes do painel. */
export const exemploVendas: RelatorioVendasEvento = {
  ...CABECALHO,
  resumo: { pedidosPagos: 4, ingressosVendidos: 5, cortesias: 1, lugaresAVenda: 12, lugaresLivres: 5, ocupacao: 0.5, entraram: 1, presenca: 1 / 6 },
  sessoes: [
    { sessionId: "S1", startsAt: S1, lugaresAVenda: 6, vendidos: 4, cortesias: 0, bloqueados: 1, emReserva: 1, livres: 1, ocupacao: 4 / 6, entraram: 1, presenca: 0.25 },
    { sessionId: "S2", startsAt: S2, lugaresAVenda: 6, vendidos: 1, cortesias: 1, bloqueados: 0, emReserva: 0, livres: 4, ocupacao: 2 / 6, entraram: 0, presenca: 0 },
  ],
  tiposIngresso: [
    { ticketTypeId: "combo", nome: "Combo 2", lugaresPorPacote: 2, ingressos: 2, pacotes: 1, valorPagoCents: 7200 },
    { ticketTypeId: "inteira", nome: "Inteira", lugaresPorPacote: 1, ingressos: 3, pacotes: null, valorPagoCents: 9000 },
  ],
  cupons: [{ cupomId: "C1", codigo: "AMIGO10", nome: null, pedidos: 2, ingressos: 3, descontoCents: 5300 }],
  descontoQuantidadeAntigo: { pedidos: 1, descontoCents: 500 },
};

/** Resposta de exemplo da API financeira (cenário da Tarefa 5), usada nos testes do painel. */
export const exemploFinanceiro: RelatorioFinanceiroEvento = {
  ...CABECALHO,
  resumo: { valorTabelaCents: 22000, descontoQuantidadeCents: 500, descontoCuponsCents: 5300, receitaCents: 16200, estornosCents: 4500, taxasCents: 479, liquidoCents: 11221, liquidoProvisorio: true },
  formasPagamento: [
    { forma: "PIX", pedidos: 1, receitaCents: 7200, taxasCents: 0, estornosCents: 0, liquidoCents: 7200 },
    { forma: "CARTAO", pedidos: 2, receitaCents: 9000, taxasCents: 479, estornosCents: 4500, liquidoCents: 4021 },
    { forma: "SEM_COBRANCA", pedidos: 1, receitaCents: 0, taxasCents: 0, estornosCents: 0, liquidoCents: 0 },
  ],
  sessoes: [
    { sessionId: "S1", startsAt: S1, receitaCents: 16200, taxasCents: 479, estornosCents: 4500, liquidoCents: 11221 },
    { sessionId: "S2", startsAt: S2, receitaCents: 0, taxasCents: 0, estornosCents: 0, liquidoCents: 0 },
  ],
  avisos: {
    taxaEmApuracao: { pagamentos: 1, receitaCents: 7200 },
    estornadosComIngressosValidos: [{ orderNumber: "P6", sessionStartsAt: S1, estornadoCents: 4500 }],
  },
};
