/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@essencia/ui/components/toaster';

import RelatoriosPage from '../app/relatorios/page';
import { apiFetch } from '../lib/api';
import { baixarRelatorioExcel } from '../lib/relatorios-excel';

vi.mock('../lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('../lib/relatorios-excel', () => ({ baixarRelatorioExcel: vi.fn() }));
vi.mock('@essencia/ui/components/toaster', () => ({ toast: { error: vi.fn() } }));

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

const estoque = {
  summary: { ENTRADA: 5, VENDA_ONLINE: -1, VENDA_PRESENCIAL: -18, AJUSTE: 0, RESERVA: -2, LIBERACAO: 1 },
  items: [
    {
      productId: 'p1', productName: 'Camiseta Polo', variantId: 'v1', size: 'M', quantity: 10, reservedQuantity: 2,
      movements: { ENTRADA: 5, VENDA_ONLINE: -1, VENDA_PRESENCIAL: -18, AJUSTE: 0, RESERVA: -2, LIBERACAO: 1 },
    },
    { productId: 'p2', productName: 'Legging', variantId: 'v2', size: '4', quantity: 0, reservedQuantity: 0, movements: movimentosZerados },
  ],
};

const interesse = {
  totalRequests: 3,
  totalItems: 4,
  byStatus: { PENDENTE: 2, CONTATADO: 1 },
  items: [{ productId: 'p1', productName: 'Camiseta Polo', variantId: 'v1', size: 'M', quantity: 4 }],
};

const preVenda = [
  {
    productId: 'p3', variantId: 'v9', productName: 'Moletom Conjunto', variantSize: '8', variantSku: 'MOL-8',
    reservedQuantity: 2, paidQuantity: 1, pickedUpQuantity: 3, totalQuantity: 6,
    customers: [{ name: 'Responsável Um', phone: '(34) 90000-0001' }],
  },
];

function resposta(data: unknown, ok = true) {
  return { ok, json: async () => ({ success: ok, data }) } as Response;
}

function mockarApi(dados: { vendas?: unknown; estoque?: unknown; interesse?: unknown; preVenda?: unknown } = {}) {
  vi.mocked(apiFetch).mockImplementation(async (url) => {
    if (url.includes('pre-venda')) return resposta(dados.preVenda ?? []);
    if (url.includes('/reports/inventory')) return resposta(dados.estoque ?? { summary: movimentosZerados, items: [] });
    if (url.includes('/reports/interest')) return resposta(dados.interesse ?? { totalRequests: 0, totalItems: 0, byStatus: {}, items: [] });
    return resposta(dados.vendas ?? { totalOrders: 0, totalAmount: 0, totalItems: 0, items: [] });
  });
}

function valorDoResumo(regiao: HTMLElement, rotulo: string) {
  const termo = within(regiao).getByText(rotulo, { selector: 'dt' });
  return termo.parentElement?.querySelector('dd')?.textContent?.replace(/\s/g, ' ');
}

function nomesDasLinhas(tabela: HTMLElement) {
  return within(tabela).getAllByRole('row').slice(1).map((linha) => within(linha).getAllByRole('cell')[1]?.querySelector('p')?.textContent);
}

describe('relatórios da loja', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 29, 10));
    mockarApi();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('consulta vendas do mês corrente e mostra estado vazio', async () => {
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Nenhuma venda no período')).toBeTruthy());
    expect(apiFetch).toHaveBeenCalledWith('/api/shop/admin/reports/sales?startDate=2026-11-01&endDate=2026-11-30');
    expect(screen.getByText('1º a 30 de novembro de 2026')).toBeTruthy();
  });

  it('não consulta a pré-venda antes de abrir a aba', async () => {
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Nenhuma venda no período')).toBeTruthy());
    expect(vi.mocked(apiFetch).mock.calls.some(([url]) => url.includes('pre-venda'))).toBe(false);
  });

  it('aplica novo período personalizado somente para a aba ativa', async () => {
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Nenhuma venda no período')).toBeTruthy());
    const chamadasAntes = vi.mocked(apiFetch).mock.calls.length;
    fireEvent.change(screen.getByLabelText('Data inicial'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Data final'), { target: { value: '2026-10-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar período' }));
    await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.length).toBe(chamadasAntes + 1));
    expect(apiFetch).toHaveBeenLastCalledWith('/api/shop/admin/reports/sales?startDate=2026-10-01&endDate=2026-10-31');
  });

  it('bloqueia período com data inicial depois da final', async () => {
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Nenhuma venda no período')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Data inicial'), { target: { value: '2026-12-10' } });
    expect(screen.getByText('A data inicial precisa ser anterior ou igual à data final.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Aplicar período' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('aplica um atalho de período na hora', async () => {
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Nenhuma venda no período')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Mês passado' }));
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith('/api/shop/admin/reports/sales?startDate=2026-10-01&endDate=2026-10-31'));
    expect((screen.getByLabelText('Data inicial') as HTMLInputElement).value).toBe('2026-10-01');
    expect(screen.getByRole('button', { name: 'Mês passado' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('1º a 31 de outubro de 2026')).toBeTruthy();
  });

  it('resume as vendas e ranqueia produtos com a grade de tamanhos', async () => {
    mockarApi({ vendas });
    render(<RelatoriosPage />);
    const resumo = await screen.findByRole('region', { name: 'Resumo das vendas' });
    expect(valorDoResumo(resumo, 'Faturamento')).toBe('R$ 500,00');
    expect(valorDoResumo(resumo, 'Pedidos pagos')).toBe('4');
    expect(valorDoResumo(resumo, 'Peças vendidas')).toBe('6');
    expect(valorDoResumo(resumo, 'Ticket médio')).toBe('R$ 125,00');

    const ranking = screen.getByRole('table', { name: 'Produtos mais vendidos' });
    expect(nomesDasLinhas(ranking)).toEqual(['Moletom', 'Camiseta Polo']);
    const linhaPolo = within(ranking).getByText('Camiseta Polo').closest('tr')!;
    expect(within(linhaPolo).getAllByRole('listitem').map((item) => item.getAttribute('aria-label'))).toEqual([
      'Tamanho 4: 3',
      'Tamanho M: 2',
    ]);
    expect(within(ranking).getByText('55%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Peças' }));
    expect(nomesDasLinhas(ranking)).toEqual(['Camiseta Polo', 'Moletom']);

    const porTamanho = screen.getByRole('list', { name: 'Peças por tamanho' });
    expect(within(porTamanho).getAllByRole('listitem').map((item) => item.getAttribute('aria-label'))).toEqual([
      'Tamanho 4: 3',
      'Tamanho 10: 1',
      'Tamanho M: 2',
    ]);
  });

  it('resume a movimentação do estoque e esconde produtos parados', async () => {
    mockarApi({ estoque });
    render(<RelatoriosPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Estoque' }));
    const resumo = await screen.findByRole('region', { name: 'Resumo do estoque' });
    expect(valorDoResumo(resumo, 'Entradas')).toBe('+5');
    expect(valorDoResumo(resumo, 'Vendas')).toBe('−19');
    expect(within(resumo).getByText('18 presencial · 1 online')).toBeTruthy();
    expect(valorDoResumo(resumo, 'Saldo atual')).toBe('10');
    expect(within(resumo).getByText('8 disponíveis · 1 variação esgotada')).toBeTruthy();

    const tabela = screen.getByRole('table', { name: 'Movimentação por produto' });
    expect(within(tabela).queryByText('Legging')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Todos os produtos/ }));
    expect(within(tabela).getByText('Legging')).toBeTruthy();
    expect(within(tabela).getByRole('listitem', { name: 'Tamanho 4: esgotado' })).toBeTruthy();
  });

  it('mostra a distribuição de interesse por status', async () => {
    mockarApi({ interesse });
    render(<RelatoriosPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Interesse' }));
    const resumo = await screen.findByRole('region', { name: 'Resumo do interesse' });
    expect(valorDoResumo(resumo, 'Solicitações')).toBe('3');
    expect(valorDoResumo(resumo, 'Peças solicitadas')).toBe('4');
    expect(valorDoResumo(resumo, 'Pendentes')).toBe('2');
    expect(valorDoResumo(resumo, 'Contatados')).toBe('1');
    expect(screen.getByRole('table', { name: 'Demanda por produto' })).toBeTruthy();
  });

  it('sugere ampliar o período quando não há interesse', async () => {
    render(<RelatoriosPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Interesse' }));
    await waitFor(() => expect(screen.getByText('Nenhuma solicitação de interesse no período')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Ver o ano todo' }));
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith('/api/shop/admin/reports/interest?startDate=2026-01-01&endDate=2026-12-31'));
  });

  it('mostra erro com nova tentativa sem converter em dados vazios', async () => {
    vi.mocked(apiFetch).mockResolvedValue(resposta(null, false));
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Não foi possível carregar o relatório')).toBeTruthy());
    expect(screen.queryByText('Nenhuma venda no período')).toBeNull();
    const chamadasAntes = vi.mocked(apiFetch).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.length).toBe(chamadasAntes + 1));
  });

  it('ignora a resposta atrasada de outra aba', async () => {
    let liberarVendas: (valor: Response) => void = () => undefined;
    vi.mocked(apiFetch).mockImplementation((url) => {
      if (url.includes('/reports/sales')) return new Promise<Response>((resolve) => { liberarVendas = resolve; });
      return Promise.resolve(resposta(estoque));
    });
    render(<RelatoriosPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Estoque' }));
    await screen.findByRole('region', { name: 'Resumo do estoque' });
    liberarVendas(resposta(vendas));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole('region', { name: 'Resumo do estoque' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Resumo das vendas' })).toBeNull();
  });

  it('mostra a pré-venda por etapa, sem filtro de período', async () => {
    mockarApi({ preVenda });
    render(<RelatoriosPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Pré-venda' }));
    await waitFor(() => expect(screen.getByText('Demanda de pré-venda')).toBeTruthy());
    expect(apiFetch).toHaveBeenCalledWith('/api/shop/admin/orders/pre-venda/summary');
    expect(screen.queryByRole('button', { name: 'Aplicar período' })).toBeNull();
    const resumo = screen.getByRole('region', { name: 'Resumo da pré-venda' });
    expect(valorDoResumo(resumo, 'Total de peças')).toBe('6');
    expect(valorDoResumo(resumo, 'Reservado')).toBe('2');
    expect(valorDoResumo(resumo, 'Pago')).toBe('1');
    expect(valorDoResumo(resumo, 'Retirado')).toBe('3');
    expect(screen.getByText('Responsável Um')).toBeTruthy();
  });

  it('mostra erro da pré-venda com nova tentativa', async () => {
    vi.mocked(apiFetch).mockImplementation(async (url) => (url.includes('pre-venda') ? resposta(null, false) : resposta(vendas)));
    render(<RelatoriosPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Pré-venda' }));
    await waitFor(() => expect(screen.getByText('Não foi possível carregar o relatório de pré-venda')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('exporta em Excel o relatório da aba ativa, só depois de carregado', async () => {
    mockarApi({ vendas });
    render(<RelatoriosPage />);
    const botao = screen.getByRole('button', { name: 'Exportar Excel' }) as HTMLButtonElement;
    expect(botao.disabled).toBe(true);
    await screen.findByRole('region', { name: 'Resumo das vendas' });
    expect(botao.disabled).toBe(false);
    fireEvent.click(botao);
    await waitFor(() =>
      expect(baixarRelatorioExcel).toHaveBeenCalledWith({ tab: 'vendas', period: { start: '2026-11-01', end: '2026-11-30' }, data: vendas }),
    );
  });

  it('exporta a pré-venda sem período', async () => {
    mockarApi({ preVenda });
    render(<RelatoriosPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Pré-venda' }));
    await waitFor(() => expect(screen.getByText('Demanda de pré-venda')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
    await waitFor(() => expect(baixarRelatorioExcel).toHaveBeenCalledWith({ tab: 'pre-venda', data: preVenda }));
  });

  it('avisa quando não consegue gerar o arquivo Excel', async () => {
    vi.mocked(baixarRelatorioExcel).mockRejectedValueOnce(new Error('falhou'));
    mockarApi({ vendas });
    render(<RelatoriosPage />);
    await screen.findByRole('region', { name: 'Resumo das vendas' });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar Excel' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não foi possível gerar o arquivo Excel. Tente de novo.'));
    expect((screen.getByRole('button', { name: 'Exportar Excel' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
