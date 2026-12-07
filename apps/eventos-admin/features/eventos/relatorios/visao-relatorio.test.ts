import { describe, expect, it } from "vitest";
import type { RelatorioFinanceiroEvento, RelatorioVendasEvento } from "@essencia/shared/types";
import { exemploFinanceiro, exemploVendas } from "./exemplos-relatorio";
import { visaoFinanceiro, visaoVendas, type BlocoRelatorio } from "./visao-relatorio";

function bloco(visao: { blocos: BlocoRelatorio[] }, titulo: string): BlocoRelatorio {
  const achado = visao.blocos.find((b) => b.titulo === titulo);
  if (!achado) throw new Error(`bloco ausente: ${titulo}`);
  return achado;
}

describe("visaoVendas", () => {
  const visao = visaoVendas(exemploVendas);

  it("monta o cabeçalho e os cartões", () => {
    expect(visao).toMatchObject({
      titulo: "Relatório de vendas",
      evento: "Espetáculo de Natal",
      geradoEm: "03/12/2026 às 22:30",
      nomeArquivo: "relatorio-vendas-espetaculo-de-natal-2026-12-03.pdf",
      avisos: [],
    });
    expect(visao.cartoes.map((c) => [c.rotulo, c.valor])).toEqual([
      ["Pedidos pagos", "4"], ["Ingressos vendidos", "5"], ["Cortesias", "1"], ["Lugares à venda", "12"], ["Lugares livres", "5"], ["Ocupação", "50%"],
      ["Entraram", "1"], ["Presença", "16,7%"],
    ]);
    expect(visao.blocos.map((b) => b.titulo)).toEqual(["Por sessão", "Entradas na portaria", "Por tipo de ingresso", "Cupons e pacotes"]);
  });

  it("monta o bloco por sessão", () => {
    const b = bloco(visao, "Por sessão");
    expect(b.colunas).toEqual(["Sessão", "À venda", "Vendidos", "Cortesias", "Bloqueados", "Em reserva", "Livres", "Ocupação"]);
    expect(b.linhas[0]).toEqual(["07/12/2026 às 19:00", "6", "4", "0", "1", "1", "1", "66,7%"]);
  });

  it("monta o bloco de entradas na portaria com total", () => {
    const b = bloco(visao, "Entradas na portaria");
    expect(b.colunas).toEqual(["Sessão", "Ingressos", "Entraram", "Não entraram", "Presença"]);
    expect(b.linhas).toEqual([
      ["07/12/2026 às 19:00", "4", "1", "3", "25%"],
      ["08/12/2026 às 19:00", "2", "0", "2", "0%"],
    ]);
    expect(b.total).toEqual(["Total", "6", "1", "5", "16,7%"]);
  });

  it("sessão sem ingresso fica fora do bloco de entradas", () => {
    const vazia = { ...exemploVendas.sessoes[0]!, sessionId: "S0", startsAt: "2026-12-06T22:00:00.000Z", vendidos: 0, cortesias: 0, entraram: 0, presenca: 0 };
    const r: RelatorioVendasEvento = { ...exemploVendas, sessoes: [exemploVendas.sessoes[0]!, vazia, exemploVendas.sessoes[1]!] };
    expect(bloco(visaoVendas(r), "Entradas na portaria").linhas.map((l) => l[0])).toEqual(["07/12/2026 às 19:00", "08/12/2026 às 19:00"]);
  });

  it("presença de 100% mostra zero em não entraram", () => {
    const s = { ...exemploVendas.sessoes[0]!, entraram: 4, presenca: 1 };
    const r: RelatorioVendasEvento = { ...exemploVendas, sessoes: [s], resumo: { ...exemploVendas.resumo, entraram: 4, presenca: 1 } };
    expect(bloco(visaoVendas(r), "Entradas na portaria").linhas[0]).toEqual(["07/12/2026 às 19:00", "4", "4", "0", "100%"]);
  });

  it("sem ingressos, o bloco de entradas fica vazio e sem total", () => {
    const sessoes = exemploVendas.sessoes.map((s) => ({ ...s, vendidos: 0, cortesias: 0, entraram: 0, presenca: 0 }));
    const r: RelatorioVendasEvento = { ...exemploVendas, sessoes, resumo: { ...exemploVendas.resumo, ingressosVendidos: 0, cortesias: 0, entraram: 0, presenca: 0 } };
    const b = bloco(visaoVendas(r), "Entradas na portaria");
    expect(b).toMatchObject({ linhas: [], vazio: "Nenhum ingresso emitido até agora." });
    expect(b.total).toBeUndefined();
  });

  it("monta o bloco por tipo com total", () => {
    const b = bloco(visao, "Por tipo de ingresso");
    expect(b.colunas).toEqual(["Tipo", "Pacotes", "Ingressos", "Valor pago"]);
    expect(b.linhas).toEqual([["Combo 2", "1", "2", "R$ 72,00"], ["Inteira", "—", "3", "R$ 90,00"]]);
    expect(b.total).toEqual(["Total", "", "5", "R$ 162,00"]);
  });

  it("monta o bloco de cupons com o desconto antigo", () => {
    expect(bloco(visao, "Cupons e pacotes").linhas).toEqual([
      ["AMIGO10", "2", "3", "R$ 53,00"],
      ["Desconto por quantidade (regra antiga)", "1", "—", "R$ 5,00"],
    ]);
  });

  it("mostra código e nome do cupom quando há nome", () => {
    const r: RelatorioVendasEvento = { ...exemploVendas, descontoQuantidadeAntigo: null, cupons: [{ ...exemploVendas.cupons[0]!, nome: "Amigos da escola" }] };
    expect(bloco(visaoVendas(r), "Cupons e pacotes").linhas).toEqual([["AMIGO10 — Amigos da escola", "2", "3", "R$ 53,00"]]);
  });

  it("sem vendas, os blocos ficam vazios com a mensagem", () => {
    const r: RelatorioVendasEvento = { ...exemploVendas, tiposIngresso: [], cupons: [], descontoQuantidadeAntigo: null };
    const v = visaoVendas(r);
    expect(bloco(v, "Por tipo de ingresso")).toMatchObject({ linhas: [], vazio: "Nenhuma venda até agora." });
    expect(bloco(v, "Por tipo de ingresso").total).toBeUndefined();
    expect(bloco(v, "Cupons e pacotes")).toMatchObject({ linhas: [], vazio: "Nenhum cupom usado." });
  });
});

describe("visaoFinanceiro", () => {
  const visao = visaoFinanceiro(exemploFinanceiro);

  it("monta o cabeçalho e os cartões", () => {
    expect(visao).toMatchObject({
      titulo: "Relatório financeiro",
      evento: "Espetáculo de Natal",
      geradoEm: "03/12/2026 às 22:30",
      nomeArquivo: "relatorio-financeiro-espetaculo-de-natal-2026-12-03.pdf",
    });
    expect(visao.cartoes.map((c) => [c.rotulo, c.valor])).toEqual([
      ["Receita", "R$ 162,00"], ["Taxas do Stripe", "R$ 4,79"], ["Estornos", "R$ 45,00"], ["Líquido para a escola", "R$ 112,21"],
    ]);
    expect(visao.cartoes[3]?.detalhe).toBe("provisório");
    expect(visao.cartoes[0]?.detalhe).toBeUndefined();
  });

  it("monta os avisos", () => {
    expect(visao.avisos).toEqual([
      "Taxa em apuração: 1 pagamento, R$ 72,00 de receita. O líquido é provisório até o Stripe informar essas taxas.",
      "Estornado no Stripe, ingressos válidos: pedido P6 (sessão 07/12/2026 às 19:00), R$ 45,00 estornado.",
    ]);
    const dois: RelatorioFinanceiroEvento = { ...exemploFinanceiro, avisos: { taxaEmApuracao: { pagamentos: 2, receitaCents: 100 }, estornadosComIngressosValidos: [] } };
    expect(visaoFinanceiro(dois).avisos).toEqual(["Taxa em apuração: 2 pagamentos, R$ 1,00 de receita. O líquido é provisório até o Stripe informar essas taxas."]);
  });

  it("monta o resumo", () => {
    const b = bloco(visao, "Resumo");
    expect(b.colunas).toEqual(["", "Valor"]);
    expect(b.linhas).toEqual([
      ["Valor de tabela", "R$ 220,00"],
      ["(-) Desconto por quantidade (regra antiga)", "R$ 5,00"],
      ["(-) Desconto de cupons", "R$ 53,00"],
      ["(=) Receita", "R$ 162,00"],
      ["(-) Estornos", "R$ 45,00"],
      ["(-) Taxas do Stripe", "R$ 4,79"],
      ["(=) Líquido para a escola (provisório)", "R$ 112,21"],
    ]);
  });

  it("resumo sem desconto antigo e sem provisório", () => {
    const r: RelatorioFinanceiroEvento = { ...exemploFinanceiro, resumo: { ...exemploFinanceiro.resumo, descontoQuantidadeCents: 0, liquidoProvisorio: false } };
    const linhas = bloco(visaoFinanceiro(r), "Resumo").linhas;
    expect(linhas).toHaveLength(6);
    expect(linhas.map((l) => l[0])).not.toContain("(-) Desconto por quantidade (regra antiga)");
    expect(linhas[5]?.[0]).toBe("(=) Líquido para a escola");
    expect(visaoFinanceiro(r).cartoes[3]?.detalhe).toBeUndefined();
  });

  it("monta formas de pagamento e sessões", () => {
    const f = bloco(visao, "Por forma de pagamento");
    expect(f.colunas).toEqual(["Forma", "Pedidos", "Receita", "Taxas", "Estornos", "Líquido"]);
    expect(f.linhas.map((l) => l[0])).toEqual(["Pix", "Cartão", "Sem cobrança (cupom de 100%)"]);
    expect(f.linhas[1]).toEqual(["Cartão", "2", "R$ 90,00", "R$ 4,79", "R$ 45,00", "R$ 40,21"]);
    expect(f.total).toEqual(["Total", "4", "R$ 162,00", "R$ 4,79", "R$ 45,00", "R$ 112,21"]);
    const s = bloco(visao, "Por sessão");
    expect(s.colunas).toEqual(["Sessão", "Receita", "Taxas", "Estornos", "Líquido"]);
    expect(s.linhas[0]).toEqual(["07/12/2026 às 19:00", "R$ 162,00", "R$ 4,79", "R$ 45,00", "R$ 112,21"]);
  });

  it("rotula pagamento não registrado", () => {
    const r: RelatorioFinanceiroEvento = { ...exemploFinanceiro, formasPagamento: [{ forma: "SEM_PAGAMENTO_REGISTRADO", pedidos: 1, receitaCents: 4500, taxasCents: 0, estornosCents: 0, liquidoCents: 4500 }] };
    expect(bloco(visaoFinanceiro(r), "Por forma de pagamento").linhas[0]?.[0]).toBe("Sem pagamento registrado");
  });

  it("não usa o sinal de menos U+2212 (o PDF só aceita WinAnsi)", () => {
    const textos = [
      ...visao.cartoes.flatMap((c) => [c.rotulo, c.valor, c.detalhe ?? ""]),
      ...visao.avisos,
      ...visao.blocos.flatMap((b) => [b.titulo, ...b.colunas, ...b.linhas.flat(), ...(b.total ?? []), b.vazio]),
    ];
    expect(textos.join("|")).not.toContain("−");
  });
});
