/** @vitest-environment node */
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { gerarArquivoExcel, montarConteudoExcel } from '../lib/relatorios-excel';

const geradoEm = new Date(2026, 10, 29, 16, 45);
const periodo = { start: '2026-11-01', end: '2026-11-30' };
const movimentosZerados = { ENTRADA: 0, VENDA_ONLINE: 0, VENDA_PRESENCIAL: 0, AJUSTE: 0, RESERVA: 0, LIBERACAO: 0 };

const vendas = {
  totalOrders: 4,
  totalAmount: 50000,
  totalItems: 6,
  items: [
    { productId: 'p1', productName: 'Camiseta Polo', variantId: 'v1', size: 'M', quantity: 2, totalAmount: 10000 },
    { productId: 'p2', productName: 'Moletom', variantId: 'v2', size: '10', quantity: 1, totalAmount: 30000 },
    { productId: 'p1', productName: 'Camiseta Polo', variantId: 'v3', size: '4', quantity: 3, totalAmount: 15000 },
  ],
};

async function abrir(buffer: ArrayBuffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
}

function valores(planilha: ExcelJS.Worksheet, linha: number) {
  return (planilha.getRow(linha).values as unknown[]).slice(1);
}

describe('exportação dos relatórios em Excel', () => {
  it('monta as vendas com ranking por receita e valores em reais', () => {
    const conteudo = montarConteudoExcel({ tab: 'vendas', period: periodo, data: vendas }, geradoEm);

    expect(conteudo.nomeArquivo).toBe('relatorio-vendas-2026-11-01-a-2026-11-30.xlsx');
    expect(conteudo.planilhas.map((planilha) => planilha.nome)).toEqual(['Produtos', 'Produtos por tamanho']);
    expect(conteudo.planilhas[0].linhas).toEqual([
      [1, 'Moletom', 1, 300, 300 / 550],
      [2, 'Camiseta Polo', 5, 250, 250 / 550],
    ]);
    expect(conteudo.planilhas[1].linhas).toEqual([
      ['Camiseta Polo', '4', 3, 150],
      ['Camiseta Polo', 'M', 2, 100],
      ['Moletom', '10', 1, 300],
    ]);
    expect(conteudo.resumo.indicadores).toEqual(
      expect.arrayContaining([
        { rotulo: 'Faturamento', valor: 500, formato: 'moeda' },
        { rotulo: 'Pedidos pagos', valor: 4, formato: 'inteiro' },
        { rotulo: 'Ticket médio', valor: 125, formato: 'moeda' },
      ]),
    );
  });

  it('gera um .xlsx com resumo, cabeçalho fixo, filtro e formato de moeda', async () => {
    const conteudo = montarConteudoExcel({ tab: 'vendas', period: periodo, data: vendas }, geradoEm);
    const workbook = await abrir(await gerarArquivoExcel(conteudo));

    expect(workbook.worksheets.map((planilha) => planilha.name)).toEqual(['Resumo', 'Produtos', 'Produtos por tamanho']);

    const resumo = workbook.getWorksheet('Resumo')!;
    expect(resumo.getCell('A1').value).toBe('Relatório de vendas');
    expect(String(resumo.getCell('A2').value)).toContain('1º a 30 de novembro de 2026');

    const produtos = workbook.getWorksheet('Produtos')!;
    expect(valores(produtos, 1)).toEqual(['#', 'Produto', 'Peças', 'Receita', 'Participação']);
    expect(valores(produtos, 2)).toEqual([1, 'Moletom', 1, 300, 300 / 550]);
    expect(produtos.getCell('D2').numFmt).toContain('R$');
    expect(produtos.getCell('E2').numFmt).toContain('%');
    expect(produtos.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(produtos.autoFilter).toBeTruthy();
  });

  it('grava texto que começa com "=" como texto, nunca como fórmula', async () => {
    const conteudo = montarConteudoExcel(
      {
        tab: 'pre-venda',
        data: [
          {
            productId: 'p1', variantId: 'v1', productName: 'Moletom', variantSize: '8', variantSku: null,
            reservedQuantity: 1, paidQuantity: 0, pickedUpQuantity: 0, totalQuantity: 1,
            customers: [{ name: '=HYPERLINK("http://exemplo.invalid")', phone: '(34) 90000-0000' }],
          },
        ],
      },
      geradoEm,
    );
    const workbook = await abrir(await gerarArquivoExcel(conteudo));
    const celula = workbook.getWorksheet('Responsáveis')!.getCell('C2');
    expect(celula.type).toBe(ExcelJS.ValueType.String);
    expect(celula.value).toBe('=HYPERLINK("http://exemplo.invalid")');
  });

  it('exporta todas as variantes do estoque com movimentos e disponível', () => {
    const conteudo = montarConteudoExcel(
      {
        tab: 'estoque',
        period: periodo,
        data: {
          summary: { ENTRADA: 5, VENDA_ONLINE: -1, VENDA_PRESENCIAL: -18, AJUSTE: 0, RESERVA: -2, LIBERACAO: 1 },
          items: [
            { productId: 'p2', productName: 'Legging', variantId: 'v2', size: '4', quantity: 0, reservedQuantity: 0, movements: movimentosZerados },
            {
              productId: 'p1', productName: 'Camiseta Polo', variantId: 'v1', size: 'M', quantity: 10, reservedQuantity: 2,
              movements: { ENTRADA: 5, VENDA_ONLINE: -1, VENDA_PRESENCIAL: -18, AJUSTE: 0, RESERVA: -2, LIBERACAO: 1 },
            },
          ],
        },
      },
      geradoEm,
    );

    expect(conteudo.nomeArquivo).toBe('relatorio-estoque-2026-11-01-a-2026-11-30.xlsx');
    const [detalhe] = conteudo.planilhas;
    expect(detalhe.nome).toBe('Estoque por tamanho');
    expect(detalhe.colunas.map((coluna) => coluna.titulo)).toEqual([
      'Produto', 'Tamanho', 'Entradas', 'Vendas presencial', 'Vendas online', 'Ajustes', 'Reservas', 'Liberações',
      'Saldo atual', 'Reservado', 'Disponível',
    ]);
    expect(detalhe.linhas).toEqual([
      ['Camiseta Polo', 'M', 5, -18, -1, 0, 2, 1, 10, 2, 8],
      ['Legging', '4', 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ]);
    expect(conteudo.resumo.indicadores).toEqual(
      expect.arrayContaining([
        { rotulo: 'Vendas', valor: -19, formato: 'sinal' },
        { rotulo: 'Variações esgotadas', valor: 1, formato: 'inteiro' },
      ]),
    );
  });

  it('exporta o interesse com os status traduzidos', () => {
    const conteudo = montarConteudoExcel(
      {
        tab: 'interesse',
        period: periodo,
        data: {
          totalRequests: 3,
          totalItems: 4,
          byStatus: { CONTATADO: 1, PENDENTE: 2 },
          items: [{ productId: 'p1', productName: 'Camiseta Polo', variantId: 'v1', size: 'M', quantity: 4 }],
        },
      },
      geradoEm,
    );

    expect(conteudo.titulo).toBe('Relatório de interesse');
    expect(conteudo.planilhas.map((planilha) => planilha.nome)).toEqual(['Produtos', 'Produtos por tamanho']);
    expect(conteudo.resumo.indicadores.map((indicador) => indicador.rotulo)).toEqual([
      'Solicitações', 'Peças solicitadas', 'Pendentes', 'Contatados',
    ]);
  });

  it('exporta a pré-venda com uma linha por responsável e data no nome do arquivo', () => {
    const conteudo = montarConteudoExcel(
      {
        tab: 'pre-venda',
        data: [
          {
            productId: 'p1', variantId: 'v1', productName: 'Moletom', variantSize: '8', variantSku: 'MOL-8',
            reservedQuantity: 2, paidQuantity: 1, pickedUpQuantity: 3, totalQuantity: 6,
            customers: [{ name: 'Responsável Um', phone: '(34) 90000-0001' }, { name: 'Responsável Dois', phone: '(34) 90000-0002' }],
          },
        ],
      },
      geradoEm,
    );

    expect(conteudo.nomeArquivo).toBe('relatorio-pre-venda-2026-11-29.xlsx');
    expect(conteudo.planilhas.map((planilha) => planilha.nome)).toEqual(['Pré-venda por tamanho', 'Responsáveis']);
    expect(conteudo.planilhas[0].linhas).toEqual([['Moletom', '8', 'MOL-8', 2, 1, 3, 6]]);
    expect(conteudo.planilhas[1].linhas).toEqual([
      ['Moletom', '8', 'Responsável Um', '(34) 90000-0001'],
      ['Moletom', '8', 'Responsável Dois', '(34) 90000-0002'],
    ]);
  });
});
