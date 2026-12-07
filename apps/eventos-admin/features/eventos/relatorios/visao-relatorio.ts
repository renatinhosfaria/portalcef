import type { FormaPagamentoRelatorio, RelatorioFinanceiroEvento, RelatorioVendasEvento } from "@essencia/shared/types";
import { formatarDataHora, formatarPercentual, formatarReais, nomeArquivoRelatorio } from "./formatar-relatorio";

export interface CartaoRelatorio { rotulo: string; valor: string; detalhe?: string }
export interface BlocoRelatorio { titulo: string; colunas: string[]; linhas: string[][]; total?: string[]; vazio: string }
export interface VisaoRelatorio {
  titulo: string;
  evento: string;
  geradoEm: string;
  cartoes: CartaoRelatorio[];
  avisos: string[];
  blocos: BlocoRelatorio[];
  nomeArquivo: string;
}

// O PDF só aceita caracteres WinAnsi: para subtrair use "(-)" com hífen comum, nunca "−" (U+2212).
const ROTULO_FORMA: Record<FormaPagamentoRelatorio, string> = {
  PIX: "Pix",
  CARTAO: "Cartão",
  SEM_COBRANCA: "Sem cobrança (cupom de 100%)",
  SEM_PAGAMENTO_REGISTRADO: "Sem pagamento registrado",
};

const numero = (n: number) => String(n);

export function visaoVendas(r: RelatorioVendasEvento): VisaoRelatorio {
  const totalIngressos = r.tiposIngresso.reduce((soma, tipo) => soma + tipo.ingressos, 0);
  const totalValor = r.tiposIngresso.reduce((soma, tipo) => soma + tipo.valorPagoCents, 0);
  const linhasCupons = r.cupons.map((c) => [
    c.nome ? `${c.codigo} — ${c.nome}` : c.codigo,
    numero(c.pedidos),
    numero(c.ingressos),
    formatarReais(c.descontoCents),
  ]);
  if (r.descontoQuantidadeAntigo) {
    linhasCupons.push(["Desconto por quantidade (regra antiga)", numero(r.descontoQuantidadeAntigo.pedidos), "—", formatarReais(r.descontoQuantidadeAntigo.descontoCents)]);
  }
  const sessoesComIngresso = r.sessoes.filter((s) => s.vendidos + s.cortesias > 0);
  const ingressosDoEvento = r.resumo.ingressosVendidos + r.resumo.cortesias;

  return {
    titulo: "Relatório de vendas",
    evento: r.titulo,
    geradoEm: formatarDataHora(r.geradoEm),
    nomeArquivo: nomeArquivoRelatorio("vendas", r.titulo, r.geradoEm),
    cartoes: [
      { rotulo: "Pedidos pagos", valor: numero(r.resumo.pedidosPagos) },
      { rotulo: "Ingressos vendidos", valor: numero(r.resumo.ingressosVendidos) },
      { rotulo: "Cortesias", valor: numero(r.resumo.cortesias) },
      { rotulo: "Lugares à venda", valor: numero(r.resumo.lugaresAVenda) },
      { rotulo: "Lugares livres", valor: numero(r.resumo.lugaresLivres) },
      { rotulo: "Ocupação", valor: formatarPercentual(r.resumo.ocupacao) },
      { rotulo: "Entraram", valor: numero(r.resumo.entraram) },
      { rotulo: "Presença", valor: formatarPercentual(r.resumo.presenca) },
    ],
    avisos: [],
    blocos: [
      {
        titulo: "Por sessão",
        colunas: ["Sessão", "À venda", "Vendidos", "Cortesias", "Bloqueados", "Em reserva", "Livres", "Ocupação"],
        linhas: r.sessoes.map((s) => [
          formatarDataHora(s.startsAt), numero(s.lugaresAVenda), numero(s.vendidos), numero(s.cortesias),
          numero(s.bloqueados), numero(s.emReserva), numero(s.livres), formatarPercentual(s.ocupacao),
        ]),
        vazio: "Nenhuma sessão.",
      },
      {
        titulo: "Entradas na portaria",
        colunas: ["Sessão", "Ingressos", "Entraram", "Não entraram", "Presença"],
        linhas: sessoesComIngresso.map((s) => {
          const ingressos = s.vendidos + s.cortesias;
          return [formatarDataHora(s.startsAt), numero(ingressos), numero(s.entraram), numero(ingressos - s.entraram), formatarPercentual(s.presenca)];
        }),
        total: sessoesComIngresso.length > 0
          ? ["Total", numero(ingressosDoEvento), numero(r.resumo.entraram), numero(ingressosDoEvento - r.resumo.entraram), formatarPercentual(r.resumo.presenca)]
          : undefined,
        vazio: "Nenhum ingresso emitido até agora.",
      },
      {
        titulo: "Por tipo de ingresso",
        colunas: ["Tipo", "Pacotes", "Ingressos", "Valor pago"],
        linhas: r.tiposIngresso.map((t) => [t.nome, t.pacotes === null ? "—" : numero(t.pacotes), numero(t.ingressos), formatarReais(t.valorPagoCents)]),
        total: r.tiposIngresso.length > 0 ? ["Total", "", numero(totalIngressos), formatarReais(totalValor)] : undefined,
        vazio: "Nenhuma venda até agora.",
      },
      {
        titulo: "Cupons e pacotes",
        colunas: ["Cupom", "Pedidos", "Ingressos", "Desconto"],
        linhas: linhasCupons,
        vazio: "Nenhum cupom usado.",
      },
    ],
  };
}

export function visaoFinanceiro(r: RelatorioFinanceiroEvento): VisaoRelatorio {
  const { resumo, avisos } = r;
  const avisosTexto: string[] = [];
  if (avisos.taxaEmApuracao) {
    const { pagamentos, receitaCents } = avisos.taxaEmApuracao;
    avisosTexto.push(`Taxa em apuração: ${pagamentos} ${pagamentos === 1 ? "pagamento" : "pagamentos"}, ${formatarReais(receitaCents)} de receita. O líquido é provisório até o Stripe informar essas taxas.`);
  }
  for (const e of avisos.estornadosComIngressosValidos) {
    avisosTexto.push(`Estornado no Stripe, ingressos válidos: pedido ${e.orderNumber} (sessão ${formatarDataHora(e.sessionStartsAt)}), ${formatarReais(e.estornadoCents)} estornado.`);
  }

  const linhasResumo: string[][] = [["Valor de tabela", formatarReais(resumo.valorTabelaCents)]];
  if (resumo.descontoQuantidadeCents > 0) {
    linhasResumo.push(["(-) Desconto por quantidade (regra antiga)", formatarReais(resumo.descontoQuantidadeCents)]);
  }
  linhasResumo.push(
    ["(-) Desconto de cupons", formatarReais(resumo.descontoCuponsCents)],
    ["(=) Receita", formatarReais(resumo.receitaCents)],
    ["(-) Estornos", formatarReais(resumo.estornosCents)],
    ["(-) Taxas do Stripe", formatarReais(resumo.taxasCents)],
    [`(=) Líquido para a escola${resumo.liquidoProvisorio ? " (provisório)" : ""}`, formatarReais(resumo.liquidoCents)],
  );

  const totalPedidos = r.formasPagamento.reduce((soma, f) => soma + f.pedidos, 0);

  return {
    titulo: "Relatório financeiro",
    evento: r.titulo,
    geradoEm: formatarDataHora(r.geradoEm),
    nomeArquivo: nomeArquivoRelatorio("financeiro", r.titulo, r.geradoEm),
    cartoes: [
      { rotulo: "Receita", valor: formatarReais(resumo.receitaCents) },
      { rotulo: "Taxas do Stripe", valor: formatarReais(resumo.taxasCents) },
      { rotulo: "Estornos", valor: formatarReais(resumo.estornosCents) },
      { rotulo: "Líquido para a escola", valor: formatarReais(resumo.liquidoCents), ...(resumo.liquidoProvisorio ? { detalhe: "provisório" } : {}) },
    ],
    avisos: avisosTexto,
    blocos: [
      { titulo: "Resumo", colunas: ["", "Valor"], linhas: linhasResumo, vazio: "Sem valores." },
      {
        titulo: "Por forma de pagamento",
        colunas: ["Forma", "Pedidos", "Receita", "Taxas", "Estornos", "Líquido"],
        linhas: r.formasPagamento.map((f) => [ROTULO_FORMA[f.forma], numero(f.pedidos), formatarReais(f.receitaCents), formatarReais(f.taxasCents), formatarReais(f.estornosCents), formatarReais(f.liquidoCents)]),
        total: r.formasPagamento.length > 0
          ? ["Total", numero(totalPedidos), formatarReais(resumo.receitaCents), formatarReais(resumo.taxasCents), formatarReais(resumo.estornosCents), formatarReais(resumo.liquidoCents)]
          : undefined,
        vazio: "Nenhuma venda até agora.",
      },
      {
        titulo: "Por sessão",
        colunas: ["Sessão", "Receita", "Taxas", "Estornos", "Líquido"],
        linhas: r.sessoes.map((s) => [formatarDataHora(s.startsAt), formatarReais(s.receitaCents), formatarReais(s.taxasCents), formatarReais(s.estornosCents), formatarReais(s.liquidoCents)]),
        vazio: "Nenhuma sessão.",
      },
    ],
  };
}
