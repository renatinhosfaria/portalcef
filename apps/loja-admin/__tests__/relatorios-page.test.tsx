/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RelatoriosPage from '../app/relatorios/page';
import { apiFetch } from '../lib/api';

vi.mock('../lib/api', () => ({ apiFetch: vi.fn() }));

describe('relatórios da loja', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiFetch).mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { totalOrders: 0, totalItems: 0, items: [] } }) } as Response);
  });

  it('consulta vendas com o mês corrente e mostra estado vazio', async () => {
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Nenhum dado no período.')).toBeTruthy());
    expect(apiFetch).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/shop\/admin\/reports\/sales\?startDate=\d{4}-\d{2}-01&endDate=\d{4}-\d{2}-\d{2}$/));
  });

  it('aplica novo período somente para a aba ativa', async () => {
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Nenhum dado no período.')).toBeTruthy());
    const callsBefore = vi.mocked(apiFetch).mock.calls.length;
    fireEvent.change(screen.getByLabelText('Data inicial'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Data final'), { target: { value: '2026-10-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar período' }));
    await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.length).toBe(callsBefore + 1));
    expect(apiFetch).toHaveBeenLastCalledWith('/api/shop/admin/reports/sales?startDate=2026-10-01&endDate=2026-10-31');
  });

  it('mantém o resumo real de pré-venda disponível', async () => {
    vi.mocked(apiFetch).mockImplementation(async (url) => {
      if (url.includes('pre-venda')) return { ok: true, json: async () => ({ data: [] }) } as Response;
      return { ok: true, json: async () => ({ success: true, data: { totalOrders: 0, totalItems: 0, items: [] } }) } as Response;
    });
    render(<RelatoriosPage />);
    await waitFor(() => expect(screen.getByText('Relatórios')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Pré-venda' }));
    await waitFor(() => expect(screen.getByText('Demanda de Pré-venda')).toBeTruthy());
    expect(apiFetch).toHaveBeenCalledWith('/api/shop/admin/orders/pre-venda/summary');
  });
});
