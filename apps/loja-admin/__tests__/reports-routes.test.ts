import { describe, expect, it, vi, beforeEach } from 'vitest';
import { GET as getSales } from '../app/api/shop/admin/reports/sales/route';
import { GET as getInventory } from '../app/api/shop/admin/reports/inventory/route';
import { GET as getInterest } from '../app/api/shop/admin/reports/interest/route';

describe('rotas de relatórios', () => {
  beforeEach(() => vi.restoreAllMocks());
  it('repassa o período e preserva status e payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true, data: [] }), { status: 206 }));
    const response = await getSales(new Request('http://localhost/api?startDate=2026-11-01&endDate=2026-11-30', { headers: { cookie: 'sid=x' } }));
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/shop/admin/reports/sales?startDate=2026-11-01&endDate=2026-11-30'), expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ Cookie: 'sid=x' }) }));
    expect(response.status).toBe(206);
    await expect(response.json()).resolves.toEqual({ success: true, data: [] });
  });
  it('expõe as três rotas', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true, data: {} }), { status: 200 }));
    await expect(getInventory(new Request('http://localhost'))).resolves.toBeInstanceOf(Response);
    await expect(getInterest(new Request('http://localhost'))).resolves.toBeInstanceOf(Response);
  });
  it('retorna erro de transporte', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const response = await getInterest(new Request('http://localhost'));
    expect(response.status).toBe(500);
  });
});
