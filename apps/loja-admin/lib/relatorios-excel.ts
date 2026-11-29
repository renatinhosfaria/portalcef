/**
 * Exportação dos relatórios da loja em Excel (.xlsx).
 *
 * A montagem do conteúdo é pura (testável sem o ExcelJS). O arquivo é gerado
 * no navegador, com os mesmos dados já carregados na tela, e o ExcelJS só é
 * baixado quando alguém clica em exportar.
 */

import type { Row } from 'exceljs';

import {
  availableQuantity,
  compareSizes,
  describePeriod,
  getInterestStatusLabel,
  groupByProduct,
  orderInterestStatuses,
  toInputDate,
  type InterestReport,
  type InventoryReport,
  type Period,
  type PreSaleSummaryItem,
  type SalesReport,
} from './relatorios';

export type EntradaExportacao =
  | { tab: 'vendas'; period: Period; data: SalesReport }
  | { tab: 'estoque'; period: Period; data: InventoryReport }
  | { tab: 'interesse'; period: Period; data: InterestReport }
  | { tab: 'pre-venda'; data: PreSaleSummaryItem[] };

export type FormatoCelula = 'texto' | 'inteiro' | 'moeda' | 'percentual' | 'sinal';
export type ValorCelula = string | number;

export interface ColunaPlanilha {
  titulo: string;
  largura: number;
  formato: FormatoCelula;
}

export interface PlanilhaRelatorio {
  nome: string;
  colunas: ColunaPlanilha[];
  linhas: ValorCelula[][];
}

export interface IndicadorResumo {
  rotulo: string;
  valor: ValorCelula;
  formato: FormatoCelula;
}

export interface ConteudoExcel {
  titulo: string;
  nomeArquivo: string;
  geradoEm: Date;
  /** Linhas de contexto abaixo do título na folha "Resumo". */
  cabecalho: string[];
  resumo: { indicadores: IndicadorResumo[] };
  planilhas: PlanilhaRelatorio[];
}

const FORMATOS_NUMERICOS: Record<FormatoCelula, string> = {
  texto: '@',
  inteiro: '#,##0',
  moeda: '"R$" #,##0.00',
  percentual: '0.0%',
  sinal: '+#,##0;-#,##0;0',
};

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ==================== MONTAGEM ====================

const reais = (centavos: number) => centavos / 100;

function porNomeETamanho<T>(getNome: (item: T) => string, getTamanho: (item: T) => string) {
  return (a: T, b: T) => getNome(a).localeCompare(getNome(b), 'pt-BR') || compareSizes(getTamanho(a), getTamanho(b));
}

function dataBR(valor: string): string {
  const [ano, mes, dia] = valor.split('-');
  return `${dia}/${mes}/${ano}`;
}

function dataHoraBR(data: Date): string {
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${dois(data.getDate())}/${dois(data.getMonth() + 1)}/${data.getFullYear()} às ${dois(data.getHours())}:${dois(data.getMinutes())}`;
}

function cabecalhoDoPeriodo(period: Period, geradoEm: Date): string[] {
  return [
    `Período: ${describePeriod(period)} (${dataBR(period.start)} a ${dataBR(period.end)})`,
    `Gerado em ${dataHoraBR(geradoEm)}`,
  ];
}

function nomeComPeriodo(relatorio: string, period: Period) {
  return `relatorio-${relatorio}-${period.start}-a-${period.end}.xlsx`;
}

function montarVendas(data: SalesReport, period: Period, geradoEm: Date): ConteudoExcel {
  const produtos = groupByProduct(data.items)
    .map((grupo) => ({
      nome: grupo.productName,
      pecas: grupo.variants.reduce((soma, variante) => soma + variante.quantity, 0),
      receita: grupo.variants.reduce((soma, variante) => soma + variante.totalAmount, 0),
    }))
    .sort((a, b) => b.receita - a.receita || b.pecas - a.pecas);
  const receitaTotal = produtos.reduce((soma, produto) => soma + produto.receita, 0);
  const ticketMedio = data.totalOrders > 0 ? Math.round(data.totalAmount / data.totalOrders) : 0;

  return {
    titulo: 'Relatório de vendas',
    nomeArquivo: nomeComPeriodo('vendas', period),
    geradoEm,
    cabecalho: [...cabecalhoDoPeriodo(period, geradoEm), 'Pedidos pagos ou retirados, pela data de confirmação do pagamento.'],
    resumo: {
      indicadores: [
        { rotulo: 'Faturamento', valor: reais(data.totalAmount), formato: 'moeda' },
        { rotulo: 'Pedidos pagos', valor: data.totalOrders, formato: 'inteiro' },
        { rotulo: 'Peças vendidas', valor: data.totalItems, formato: 'inteiro' },
        { rotulo: 'Ticket médio', valor: reais(ticketMedio), formato: 'moeda' },
        { rotulo: 'Produtos diferentes', valor: produtos.length, formato: 'inteiro' },
      ],
    },
    planilhas: [
      {
        nome: 'Produtos',
        colunas: [
          { titulo: '#', largura: 6, formato: 'inteiro' },
          { titulo: 'Produto', largura: 42, formato: 'texto' },
          { titulo: 'Peças', largura: 10, formato: 'inteiro' },
          { titulo: 'Receita', largura: 16, formato: 'moeda' },
          { titulo: 'Participação', largura: 14, formato: 'percentual' },
        ],
        linhas: produtos.map((produto, indice) => [
          indice + 1,
          produto.nome,
          produto.pecas,
          reais(produto.receita),
          receitaTotal > 0 ? produto.receita / receitaTotal : 0,
        ]),
      },
      {
        nome: 'Produtos por tamanho',
        colunas: [
          { titulo: 'Produto', largura: 42, formato: 'texto' },
          { titulo: 'Tamanho', largura: 10, formato: 'texto' },
          { titulo: 'Peças', largura: 10, formato: 'inteiro' },
          { titulo: 'Receita', largura: 16, formato: 'moeda' },
        ],
        linhas: [...data.items]
          .sort(porNomeETamanho((item) => item.productName, (item) => item.size))
          .map((item) => [item.productName, item.size, item.quantity, reais(item.totalAmount)]),
      },
    ],
  };
}

function montarEstoque(data: InventoryReport, period: Period, geradoEm: Date): ConteudoExcel {
  const { summary } = data;
  const itens = [...data.items].sort(porNomeETamanho((item) => item.productName, (item) => item.size));

  return {
    titulo: 'Relatório de estoque',
    nomeArquivo: nomeComPeriodo('estoque', period),
    geradoEm,
    cabecalho: [
      ...cabecalhoDoPeriodo(period, geradoEm),
      'Movimentos lançados no período. Saldo, reservado e disponível são os valores atuais, no momento da exportação.',
    ],
    resumo: {
      indicadores: [
        { rotulo: 'Entradas', valor: summary.ENTRADA, formato: 'sinal' },
        { rotulo: 'Vendas', valor: summary.VENDA_PRESENCIAL + summary.VENDA_ONLINE, formato: 'sinal' },
        { rotulo: 'Vendas presencial', valor: summary.VENDA_PRESENCIAL, formato: 'sinal' },
        { rotulo: 'Vendas online', valor: summary.VENDA_ONLINE, formato: 'sinal' },
        { rotulo: 'Ajustes', valor: summary.AJUSTE, formato: 'sinal' },
        { rotulo: 'Reservas', valor: Math.abs(summary.RESERVA), formato: 'inteiro' },
        { rotulo: 'Liberações', valor: summary.LIBERACAO, formato: 'inteiro' },
        { rotulo: 'Saldo atual', valor: itens.reduce((soma, item) => soma + item.quantity, 0), formato: 'inteiro' },
        { rotulo: 'Disponível', valor: itens.reduce((soma, item) => soma + availableQuantity(item), 0), formato: 'inteiro' },
        { rotulo: 'Variações esgotadas', valor: itens.filter((item) => availableQuantity(item) === 0).length, formato: 'inteiro' },
      ],
    },
    planilhas: [
      {
        nome: 'Estoque por tamanho',
        colunas: [
          { titulo: 'Produto', largura: 42, formato: 'texto' },
          { titulo: 'Tamanho', largura: 10, formato: 'texto' },
          { titulo: 'Entradas', largura: 11, formato: 'sinal' },
          { titulo: 'Vendas presencial', largura: 18, formato: 'sinal' },
          { titulo: 'Vendas online', largura: 15, formato: 'sinal' },
          { titulo: 'Ajustes', largura: 11, formato: 'sinal' },
          { titulo: 'Reservas', largura: 11, formato: 'inteiro' },
          { titulo: 'Liberações', largura: 12, formato: 'inteiro' },
          { titulo: 'Saldo atual', largura: 13, formato: 'inteiro' },
          { titulo: 'Reservado', largura: 12, formato: 'inteiro' },
          { titulo: 'Disponível', largura: 12, formato: 'inteiro' },
        ],
        linhas: itens.map((item) => [
          item.productName,
          item.size,
          item.movements.ENTRADA,
          item.movements.VENDA_PRESENCIAL,
          item.movements.VENDA_ONLINE,
          item.movements.AJUSTE,
          Math.abs(item.movements.RESERVA),
          item.movements.LIBERACAO,
          item.quantity,
          item.reservedQuantity,
          availableQuantity(item),
        ]),
      },
    ],
  };
}

function montarInteresse(data: InterestReport, period: Period, geradoEm: Date): ConteudoExcel {
  const produtos = groupByProduct(data.items)
    .map((grupo) => ({ nome: grupo.productName, pecas: grupo.variants.reduce((soma, variante) => soma + variante.quantity, 0) }))
    .sort((a, b) => b.pecas - a.pecas || a.nome.localeCompare(b.nome, 'pt-BR'));
  const pecasTotais = produtos.reduce((soma, produto) => soma + produto.pecas, 0);

  return {
    titulo: 'Relatório de interesse',
    nomeArquivo: nomeComPeriodo('interesse', period),
    geradoEm,
    cabecalho: [...cabecalhoDoPeriodo(period, geradoEm), 'Solicitações de aviso para produtos sem estoque, pela data do pedido.'],
    resumo: {
      indicadores: [
        { rotulo: 'Solicitações', valor: data.totalRequests, formato: 'inteiro' },
        { rotulo: 'Peças solicitadas', valor: data.totalItems, formato: 'inteiro' },
        ...orderInterestStatuses(data.byStatus).map(([status, quantidade]) => ({
          rotulo: getInterestStatusLabel(status),
          valor: quantidade,
          formato: 'inteiro' as const,
        })),
      ],
    },
    planilhas: [
      {
        nome: 'Produtos',
        colunas: [
          { titulo: '#', largura: 6, formato: 'inteiro' },
          { titulo: 'Produto', largura: 42, formato: 'texto' },
          { titulo: 'Peças', largura: 10, formato: 'inteiro' },
          { titulo: 'Participação', largura: 14, formato: 'percentual' },
        ],
        linhas: produtos.map((produto, indice) => [indice + 1, produto.nome, produto.pecas, pecasTotais > 0 ? produto.pecas / pecasTotais : 0]),
      },
      {
        nome: 'Produtos por tamanho',
        colunas: [
          { titulo: 'Produto', largura: 42, formato: 'texto' },
          { titulo: 'Tamanho', largura: 10, formato: 'texto' },
          { titulo: 'Peças', largura: 10, formato: 'inteiro' },
        ],
        linhas: [...data.items]
          .sort(porNomeETamanho((item) => item.productName, (item) => item.size))
          .map((item) => [item.productName, item.size, item.quantity]),
      },
    ],
  };
}

function montarPreVenda(data: PreSaleSummaryItem[], geradoEm: Date): ConteudoExcel {
  const itens = [...data].sort(porNomeETamanho((item) => item.productName, (item) => item.variantSize));
  const somar = (campo: 'reservedQuantity' | 'paidQuantity' | 'pickedUpQuantity' | 'totalQuantity') =>
    itens.reduce((soma, item) => soma + item[campo], 0);

  return {
    titulo: 'Relatório de pré-venda',
    nomeArquivo: `relatorio-pre-venda-${toInputDate(geradoEm)}.xlsx`,
    geradoEm,
    cabecalho: ['Todos os pedidos de pré-venda, sem filtro de período.', `Gerado em ${dataHoraBR(geradoEm)}`],
    resumo: {
      indicadores: [
        { rotulo: 'Total de peças', valor: somar('totalQuantity'), formato: 'inteiro' },
        { rotulo: 'Reservado (aguardando pagamento)', valor: somar('reservedQuantity'), formato: 'inteiro' },
        { rotulo: 'Pago (aguardando retirada)', valor: somar('paidQuantity'), formato: 'inteiro' },
        { rotulo: 'Retirado', valor: somar('pickedUpQuantity'), formato: 'inteiro' },
      ],
    },
    planilhas: [
      {
        nome: 'Pré-venda por tamanho',
        colunas: [
          { titulo: 'Produto', largura: 42, formato: 'texto' },
          { titulo: 'Tamanho', largura: 10, formato: 'texto' },
          { titulo: 'SKU', largura: 16, formato: 'texto' },
          { titulo: 'Reservado', largura: 12, formato: 'inteiro' },
          { titulo: 'Pago', largura: 10, formato: 'inteiro' },
          { titulo: 'Retirado', largura: 11, formato: 'inteiro' },
          { titulo: 'Total', largura: 10, formato: 'inteiro' },
        ],
        linhas: itens.map((item) => [
          item.productName,
          item.variantSize,
          item.variantSku ?? '',
          item.reservedQuantity,
          item.paidQuantity,
          item.pickedUpQuantity,
          item.totalQuantity,
        ]),
      },
      {
        nome: 'Responsáveis',
        colunas: [
          { titulo: 'Produto', largura: 42, formato: 'texto' },
          { titulo: 'Tamanho', largura: 10, formato: 'texto' },
          { titulo: 'Responsável', largura: 36, formato: 'texto' },
          { titulo: 'Telefone', largura: 18, formato: 'texto' },
        ],
        linhas: itens.flatMap((item) =>
          item.customers.map((cliente) => [item.productName, item.variantSize, cliente.name, cliente.phone]),
        ),
      },
    ],
  };
}

export function montarConteudoExcel(entrada: EntradaExportacao, geradoEm: Date): ConteudoExcel {
  switch (entrada.tab) {
    case 'vendas':
      return montarVendas(entrada.data, entrada.period, geradoEm);
    case 'estoque':
      return montarEstoque(entrada.data, entrada.period, geradoEm);
    case 'interesse':
      return montarInteresse(entrada.data, entrada.period, geradoEm);
    case 'pre-venda':
      return montarPreVenda(entrada.data, geradoEm);
  }
}

// ==================== ARQUIVO ====================

const COR_CABECALHO = 'FF4D6A19';
const COR_TEXTO_SECUNDARIO = 'FF64748B';
const COR_LINHA = 'FFE2E8F0';

export async function gerarArquivoExcel(conteudo: ConteudoExcel): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portal CEF';
  workbook.created = conteudo.geradoEm;

  const resumo = workbook.addWorksheet('Resumo', { properties: { tabColor: { argb: 'FFA3D154' } } });
  resumo.columns = [{ width: 36 }, { width: 20 }];
  resumo.getCell('A1').value = conteudo.titulo;
  resumo.getCell('A1').font = { bold: true, size: 14 };
  conteudo.cabecalho.forEach((texto, indice) => {
    const celula = resumo.getCell(indice + 2, 1);
    celula.value = texto;
    celula.font = { color: { argb: COR_TEXTO_SECUNDARIO } };
  });

  const linhaTitulos = conteudo.cabecalho.length + 3;
  const titulos = resumo.getRow(linhaTitulos);
  titulos.values = ['Indicador', 'Valor'];
  estilizarCabecalho(titulos, ['texto', 'inteiro']);
  conteudo.resumo.indicadores.forEach((indicador, indice) => {
    const linha = resumo.getRow(linhaTitulos + 1 + indice);
    linha.getCell(1).value = indicador.rotulo;
    linha.getCell(2).value = indicador.valor;
    linha.getCell(2).numFmt = FORMATOS_NUMERICOS[indicador.formato];
    linha.getCell(2).font = { bold: true };
    linha.eachCell((celula) => {
      celula.border = { bottom: { style: 'thin', color: { argb: COR_LINHA } } };
    });
  });

  for (const planilha of conteudo.planilhas) {
    const folha = workbook.addWorksheet(planilha.nome, { views: [{ state: 'frozen', ySplit: 1 }] });
    folha.columns = planilha.colunas.map((coluna) => ({ header: coluna.titulo, width: coluna.largura }));
    estilizarCabecalho(folha.getRow(1), planilha.colunas.map((coluna) => coluna.formato));

    for (const valores of planilha.linhas) {
      const linha = folha.addRow(valores);
      planilha.colunas.forEach((coluna, indice) => {
        const celula = linha.getCell(indice + 1);
        celula.numFmt = FORMATOS_NUMERICOS[coluna.formato];
        celula.border = { bottom: { style: 'thin', color: { argb: COR_LINHA } } };
      });
    }

    folha.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: planilha.colunas.length } };
  }

  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}

function estilizarCabecalho(linha: Row, formatos: FormatoCelula[]) {
  linha.height = 22;
  linha.eachCell((celula, coluna) => {
    celula.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    celula.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COR_CABECALHO } };
    celula.alignment = { vertical: 'middle', horizontal: formatos[coluna - 1] === 'texto' ? 'left' : 'right' };
  });
}

export async function baixarRelatorioExcel(entrada: EntradaExportacao, geradoEm: Date = new Date()): Promise<void> {
  const conteudo = montarConteudoExcel(entrada, geradoEm);
  const arquivo = await gerarArquivoExcel(conteudo);
  const url = URL.createObjectURL(new Blob([arquivo], { type: XLSX_MIME }));
  const link = document.createElement('a');
  link.href = url;
  link.download = conteudo.nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
