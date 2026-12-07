import type {
  FormaPagamentoRelatorio,
  RelatorioFinanceiroEvento,
  RelatorioVendasEvento,
  ValoresFinanceirosRelatorio,
} from "@essencia/shared/types";

export const STATUS_PEDIDO_PAGO = ["CONFIRMADO", "USADO", "NO_SHOW"] as const;
export const STATUS_INGRESSO_VALIDO = ["EMITIDO", "USADO"] as const;
/** Sessões que estão ou estiveram à venda; canceladas e em rascunho ficam fora dos lugares à venda. */
export const STATUS_SESSAO_A_VENDA = ["PUBLICADA", "ESGOTADA", "ENCERRADA"] as const;

export interface DadosRelatorioEvento {
  evento: { id: string; titulo: string };
  sessoes: Array<{ id: string; startsAt: Date; status: string }>;
  inventario: Array<{ sessionId: string; status: string; quantidade: number }>;
  pedidos: Array<{ id: string; orderNumber: string; sessionId: string; origin: string; status: string; totalCents: number; offerDiscountCents: number; couponDiscountCents: number; appliedCouponId: string | null }>;
  itens: Array<{ orderId: string; ticketTypeId: string; totalPriceCents: number }>;
  ingressos: Array<{ orderId: string; ticketTypeId: string; status: string }>;
  /** Só pagamentos APROVADO. */
  pagamentos: Array<{ orderId: string; method: string; taxaStripeCents: number | null; estornadoCents: number; taxaSincronizadaEm: Date | null }>;
  tiposIngresso: Array<{ id: string; nome: string; lugaresPorPacote: number }>;
  cupons: Array<{ id: string; codigo: string; nome: string | null }>;
}

type Pedido = DadosRelatorioEvento["pedidos"][number];
type Pagamento = DadosRelatorioEvento["pagamentos"][number];

const soma = (valores: number[]) => valores.reduce((total, valor) => total + valor, 0);

/** Fração de 0 a 1 (ocupação, presença); com total 0 vale 0 (nunca NaN nem Infinity). */
function fracao(parte: number, total: number): number {
  return total > 0 ? parte / total : 0;
}

function agrupar<T>(itens: T[], chave: (item: T) => string): Map<string, T[]> {
  const grupos = new Map<string, T[]>();
  for (const item of itens) {
    const chaveItem = chave(item);
    const grupo = grupos.get(chaveItem);
    if (grupo) grupo.push(item);
    else grupos.set(chaveItem, [item]);
  }
  return grupos;
}

const ehPedidoPago = (pedido: Pedido) =>
  pedido.origin === "VENDA" && (STATUS_PEDIDO_PAGO as readonly string[]).includes(pedido.status);

const ehIngressoValido = (ingresso: { status: string }) =>
  (STATUS_INGRESSO_VALIDO as readonly string[]).includes(ingresso.status);

function sessoesOrdenadas(dados: DadosRelatorioEvento) {
  return [...dados.sessoes].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

function cabecalho(dados: DadosRelatorioEvento, geradoEm: Date) {
  return { eventId: dados.evento.id, titulo: dados.evento.titulo, geradoEm: geradoEm.toISOString() };
}

export function montarRelatorioVendas(dados: DadosRelatorioEvento, geradoEm: Date): RelatorioVendasEvento {
  const pagos = dados.pedidos.filter(ehPedidoPago);
  const idsPagos = new Set(pagos.map((pedido) => pedido.id));
  const idsCortesia = new Set(dados.pedidos.filter((pedido) => pedido.origin === "CORTESIA").map((pedido) => pedido.id));
  const sessaoDoPedido = new Map(dados.pedidos.map((pedido) => [pedido.id, pedido.sessionId]));

  const ingressosValidos = dados.ingressos.filter(ehIngressoValido);
  const ingressosVendidos = ingressosValidos.filter((ingresso) => idsPagos.has(ingresso.orderId));
  const ingressosCortesia = ingressosValidos.filter((ingresso) => idsCortesia.has(ingresso.orderId));
  // Entrou na porta: ingresso válido (vendido ou cortesia) marcado USADO pelo check-in.
  const entradas = [...ingressosVendidos, ...ingressosCortesia].filter((ingresso) => ingresso.status === "USADO");

  const sessoesAVenda = new Set(
    dados.sessoes.filter((sessao) => (STATUS_SESSAO_A_VENDA as readonly string[]).includes(sessao.status)).map((sessao) => sessao.id),
  );
  const inventarioAVenda = dados.inventario.filter((linha) => sessoesAVenda.has(linha.sessionId));
  const lugaresDoInventario = (sessionId: string | null, status: (s: string) => boolean) =>
    soma(inventarioAVenda.filter((linha) => (sessionId === null || linha.sessionId === sessionId) && status(linha.status)).map((linha) => linha.quantidade));
  const ehLivre = (status: string) => status === "DISPONIVEL" || status === "LIBERADO";
  const naoBloqueado = (status: string) => status !== "BLOQUEADO";

  const contarPorSessao = (ingressos: Array<{ orderId: string }>, sessionId: string) =>
    ingressos.filter((ingresso) => sessaoDoPedido.get(ingresso.orderId) === sessionId).length;

  const sessoes = sessoesOrdenadas(dados).map((sessao) => {
    const lugaresAVenda = lugaresDoInventario(sessao.id, naoBloqueado);
    const vendidos = contarPorSessao(ingressosVendidos, sessao.id);
    const cortesias = contarPorSessao(ingressosCortesia, sessao.id);
    const entraram = contarPorSessao(entradas, sessao.id);
    return {
      sessionId: sessao.id,
      startsAt: sessao.startsAt.toISOString(),
      lugaresAVenda,
      vendidos,
      cortesias,
      bloqueados: lugaresDoInventario(sessao.id, (s) => s === "BLOQUEADO"),
      emReserva: lugaresDoInventario(sessao.id, (s) => s === "RESERVADO"),
      livres: lugaresDoInventario(sessao.id, ehLivre),
      ocupacao: fracao(vendidos + cortesias, lugaresAVenda),
      entraram,
      presenca: fracao(entraram, vendidos + cortesias),
    };
  });

  const lugaresAVenda = lugaresDoInventario(null, naoBloqueado);
  const ocupadosAVenda = soma(sessoes.filter((sessao) => sessoesAVenda.has(sessao.sessionId)).map((sessao) => sessao.vendidos + sessao.cortesias));

  const itensPagos = dados.itens.filter((item) => idsPagos.has(item.orderId));
  const itensPorTipo = agrupar(itensPagos, (item) => item.ticketTypeId);
  const ingressosPorTipo = agrupar(ingressosVendidos, (ingresso) => ingresso.ticketTypeId);
  const tiposIngresso = dados.tiposIngresso
    .filter((tipo) => itensPorTipo.has(tipo.id) || ingressosPorTipo.has(tipo.id))
    .map((tipo) => {
      const itens = itensPorTipo.get(tipo.id) ?? [];
      return {
        ticketTypeId: tipo.id,
        nome: tipo.nome,
        lugaresPorPacote: tipo.lugaresPorPacote,
        ingressos: ingressosPorTipo.get(tipo.id)?.length ?? 0,
        pacotes: tipo.lugaresPorPacote > 1 ? Math.floor(itens.length / tipo.lugaresPorPacote) : null,
        valorPagoCents: soma(itens.map((item) => item.totalPriceCents)),
      };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  const pagosPorCupom = agrupar(pagos.filter((pedido) => pedido.appliedCouponId !== null), (pedido) => pedido.appliedCouponId as string);
  const cupons = [...pagosPorCupom.entries()]
    .map(([cupomId, pedidos]) => {
      const cupom = dados.cupons.find((c) => c.id === cupomId);
      const idsDoCupom = new Set(pedidos.map((pedido) => pedido.id));
      return {
        cupomId,
        codigo: cupom?.codigo ?? cupomId,
        nome: cupom?.nome ?? null,
        pedidos: pedidos.length,
        ingressos: ingressosVendidos.filter((ingresso) => idsDoCupom.has(ingresso.orderId)).length,
        descontoCents: soma(pedidos.map((pedido) => pedido.couponDiscountCents)),
      };
    })
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR"));

  const pedidosComDescontoAntigo = pagos.filter((pedido) => pedido.offerDiscountCents > 0);

  return {
    ...cabecalho(dados, geradoEm),
    resumo: {
      pedidosPagos: pagos.length,
      ingressosVendidos: ingressosVendidos.length,
      cortesias: ingressosCortesia.length,
      lugaresAVenda,
      lugaresLivres: lugaresDoInventario(null, ehLivre),
      ocupacao: fracao(ocupadosAVenda, lugaresAVenda),
      entraram: entradas.length,
      presenca: fracao(entradas.length, ingressosVendidos.length + ingressosCortesia.length),
    },
    sessoes,
    tiposIngresso,
    cupons,
    descontoQuantidadeAntigo: pedidosComDescontoAntigo.length > 0
      ? { pedidos: pedidosComDescontoAntigo.length, descontoCents: soma(pedidosComDescontoAntigo.map((pedido) => pedido.offerDiscountCents)) }
      : null,
  };
}

function formaDoPedido(pedido: Pedido, pagamento: Pagamento | undefined): FormaPagamentoRelatorio {
  if (pedido.totalCents === 0) return "SEM_COBRANCA";
  if (!pagamento) return "SEM_PAGAMENTO_REGISTRADO";
  return pagamento.method === "pix" ? "PIX" : "CARTAO";
}

function valoresFinanceiros(pedidos: Pedido[], pagamentoDoPedido: Map<string, Pagamento>): ValoresFinanceirosRelatorio {
  const receitaCents = soma(pedidos.map((pedido) => pedido.totalCents));
  const estornosCents = soma(pedidos.map((pedido) => pagamentoDoPedido.get(pedido.id)?.estornadoCents ?? 0));
  const taxasCents = soma(pedidos.map((pedido) => pagamentoDoPedido.get(pedido.id)?.taxaStripeCents ?? 0));
  return { receitaCents, taxasCents, estornosCents, liquidoCents: receitaCents - estornosCents - taxasCents };
}

const ORDEM_FORMAS: FormaPagamentoRelatorio[] = ["PIX", "CARTAO", "SEM_COBRANCA", "SEM_PAGAMENTO_REGISTRADO"];

export function montarRelatorioFinanceiro(dados: DadosRelatorioEvento, geradoEm: Date): RelatorioFinanceiroEvento {
  const pagos = dados.pedidos.filter(ehPedidoPago);
  const pagamentoDoPedido = new Map(dados.pagamentos.map((pagamento) => [pagamento.orderId, pagamento]));

  const descontoQuantidadeCents = soma(pagos.map((pedido) => pedido.offerDiscountCents));
  const descontoCuponsCents = soma(pagos.map((pedido) => pedido.couponDiscountCents));
  const totais = valoresFinanceiros(pagos, pagamentoDoPedido);

  const pagosPorForma = agrupar(pagos, (pedido) => formaDoPedido(pedido, pagamentoDoPedido.get(pedido.id)));
  const formasPagamento = ORDEM_FORMAS
    .filter((forma) => pagosPorForma.has(forma))
    .map((forma) => {
      const pedidos = pagosPorForma.get(forma) ?? [];
      return { forma, pedidos: pedidos.length, ...valoresFinanceiros(pedidos, pagamentoDoPedido) };
    });

  const sessoes = sessoesOrdenadas(dados).map((sessao) => ({
    sessionId: sessao.id,
    startsAt: sessao.startsAt.toISOString(),
    ...valoresFinanceiros(pagos.filter((pedido) => pedido.sessionId === sessao.id), pagamentoDoPedido),
  }));

  const taxaPendente = pagos.filter((pedido) => {
    const pagamento = pagamentoDoPedido.get(pedido.id);
    return pedido.totalCents > 0 && pagamento !== undefined && pagamento.taxaSincronizadaEm === null;
  });

  const inicioDaSessao = new Map(dados.sessoes.map((sessao) => [sessao.id, sessao.startsAt]));
  const estornadosComIngressosValidos = pagos
    .filter((pedido) => (pagamentoDoPedido.get(pedido.id)?.estornadoCents ?? 0) > 0)
    .sort((a, b) => a.orderNumber.localeCompare(b.orderNumber, "pt-BR"))
    .map((pedido) => ({
      orderNumber: pedido.orderNumber,
      sessionStartsAt: (inicioDaSessao.get(pedido.sessionId) as Date).toISOString(),
      estornadoCents: pagamentoDoPedido.get(pedido.id)?.estornadoCents ?? 0,
    }));

  return {
    ...cabecalho(dados, geradoEm),
    resumo: {
      valorTabelaCents: totais.receitaCents + descontoQuantidadeCents + descontoCuponsCents,
      descontoQuantidadeCents,
      descontoCuponsCents,
      ...totais,
      liquidoProvisorio: taxaPendente.length > 0,
    },
    formasPagamento,
    sessoes,
    avisos: {
      taxaEmApuracao: taxaPendente.length > 0
        ? { pagamentos: taxaPendente.length, receitaCents: soma(taxaPendente.map((pedido) => pedido.totalCents)) }
        : null,
      estornadosComIngressosValidos,
    },
  };
}
