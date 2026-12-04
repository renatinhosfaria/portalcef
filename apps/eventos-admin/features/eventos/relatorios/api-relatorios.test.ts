import { afterEach, describe, expect, it, vi } from "vitest";
import { obterRelatorioFinanceiro, obterRelatorioVendas } from "./api-relatorios";
import { exemploFinanceiro, exemploVendas } from "./exemplos-relatorio";

const BASE = "/eventos-admin/api/eventos/admin/ev-1/relatorios";

afterEach(() => vi.unstubAllGlobals());

describe("api-relatorios", () => {
  it("obtém o relatório de vendas com credenciais", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data: exemploVendas })));
    vi.stubGlobal("fetch", fetchMock);
    await expect(obterRelatorioVendas("ev-1")).resolves.toEqual(exemploVendas);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/vendas`);
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");
  });

  it("obtém o relatório financeiro com credenciais", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data: exemploFinanceiro })));
    vi.stubGlobal("fetch", fetchMock);
    await expect(obterRelatorioFinanceiro("ev-1")).resolves.toEqual(exemploFinanceiro);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/financeiro`);
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");
  });

  it("transforma a resposta de erro da API em Error com a mensagem", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: false, error: { message: "Acesso negado" } }), { status: 403 })));
    await expect(obterRelatorioVendas("ev-1")).rejects.toThrow("Acesso negado");
  });
});
