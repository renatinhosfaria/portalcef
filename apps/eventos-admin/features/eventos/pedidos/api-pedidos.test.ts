import { afterEach, describe, expect, it, vi } from "vitest";
import type { PedidoAdminResumo, PedidoComIngressos } from "@essencia/shared/types";
import { corrigirContatoPedido, listarPedidos, obterVoucherPedido } from "./api-pedidos";

const resumo = { id: "p-1", orderNumber: "PED0001" } as PedidoAdminResumo;
const voucher = { orderNumber: "PED0001" } as PedidoComIngressos;
const BASE = "/eventos-admin/api/eventos/admin/ev-1/pedidos";

afterEach(() => vi.unstubAllGlobals());

describe("api-pedidos", () => {
  it("lista os pedidos com credenciais", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data: [resumo] })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(listarPedidos("ev-1")).resolves.toEqual([resumo]);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(BASE);
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBeUndefined();
  });

  it("obtém o voucher do pedido", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data: voucher })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(obterVoucherPedido("ev-1", "p-1")).resolves.toEqual(voucher);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/p-1/voucher`);
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");
  });

  it("corrige o contato com PATCH e corpo JSON", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data: resumo })));
    vi.stubGlobal("fetch", fetchMock);
    const input = { email: "novo@exemplo.com", phone: "34999991234", motivo: "E-mail digitado errado" };

    await expect(corrigirContatoPedido("ev-1", "p-1", input)).resolves.toEqual(resumo);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`${BASE}/p-1/contato`);
    expect(init?.method).toBe("PATCH");
    expect(init?.credentials).toBe("include");
    expect(init?.body).toBe(JSON.stringify(input));
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });

  it("transforma o erro da API em exceção com a mensagem dela", async () => {
    const erro = () => new Response(JSON.stringify({ success: false, error: { message: "Pedido não encontrado" } }), { status: 404 });
    vi.stubGlobal("fetch", vi.fn(async () => erro()));

    await expect(listarPedidos("ev-1")).rejects.toThrow("Pedido não encontrado");
    await expect(obterVoucherPedido("ev-1", "p-1")).rejects.toThrow("Pedido não encontrado");
    await expect(corrigirContatoPedido("ev-1", "p-1", { email: "a@b.com", phone: "34999991234", motivo: "teste" })).rejects.toThrow("Pedido não encontrado");
  });

  it("resposta de erro sem corpo vira mensagem padrão em português", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502 })));
    await expect(listarPedidos("ev-1")).rejects.toThrow("Não foi possível concluir a operação. Tente de novo.");
  });

  it("falha de rede vira mensagem de servidor em português", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(listarPedidos("ev-1")).rejects.toThrow("Não foi possível falar com o servidor. Tente de novo.");
  });
});
