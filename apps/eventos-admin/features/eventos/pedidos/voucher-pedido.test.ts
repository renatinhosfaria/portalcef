// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PedidoComIngressos } from "@essencia/shared/types";
import { baixarVoucher, compartilharVoucherPedido } from "./voucher-pedido";
import { obterVoucherPedido } from "./api-pedidos";
import { gerarPdfIngressos, nomeArquivoIngresso } from "@essencia/components/eventos/pdf-ingresso";

vi.mock("./api-pedidos", () => ({ obterVoucherPedido: vi.fn() }));
vi.mock("@essencia/components/eventos/pdf-ingresso", async (importOriginal) => ({
  ...await importOriginal<typeof import("@essencia/components/eventos/pdf-ingresso")>(),
  gerarPdfIngressos: vi.fn(),
  nomeArquivoIngresso: vi.fn((_pedido: unknown, ingresso?: { numero: string }) => (ingresso ? `ingresso-ORD-1-${ingresso.numero}.pdf` : "ingressos-ORD-1.pdf")),
}));

const pedido = { orderNumber: "ORD-1", tickets: [{ numero: "00000001" }, { numero: "00000002" }], event: { imageUrl: "https://exemplo.test/arte.jpg" } } as unknown as PedidoComIngressos;
let cliques: string[];

beforeEach(() => {
  cliques = [];
  vi.mocked(obterVoucherPedido).mockResolvedValue(pedido);
  vi.mocked(gerarPdfIngressos).mockResolvedValue(new Blob(["pdf"], { type: "application/pdf" }));
  const criar = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    if (tag !== "a") return criar(tag);
    const link = criar("a");
    return Object.assign(link, { click: () => { cliques.push(link.download); } });
  }) as typeof document.createElement);
  vi.stubGlobal("navigator", { canShare: () => true, share: vi.fn().mockResolvedValue(undefined) });
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

describe("voucher do pedido", () => {
  it("baixa o pedido inteiro com variante INGRESSO sem chamar navigator.share", async () => {
    await baixarVoucher("ev-1", "ped-1");
    expect(obterVoucherPedido).toHaveBeenCalledWith("ev-1", "ped-1");
    expect(gerarPdfIngressos).toHaveBeenCalledWith(pedido, pedido.tickets, expect.objectContaining({ carregarArte: expect.any(Function), variante: "INGRESSO" }));
    expect(nomeArquivoIngresso).toHaveBeenCalledWith(pedido, undefined);
    expect(cliques).toEqual(["ingressos-ORD-1.pdf"]);
    expect(navigator.share).not.toHaveBeenCalled();
  });

  it("baixa só o ingresso escolhido", async () => {
    await baixarVoucher("ev-1", "ped-1", "00000002");
    expect(gerarPdfIngressos).toHaveBeenCalledWith(pedido, [pedido.tickets[1]], expect.objectContaining({ variante: "INGRESSO" }));
    expect(nomeArquivoIngresso).toHaveBeenCalledWith(pedido, pedido.tickets[1]);
    expect(cliques).toEqual(["ingresso-ORD-1-00000002.pdf"]);
  });

  it("compartilha e informa quando caiu no download", async () => {
    expect(await compartilharVoucherPedido("ev-1", "ped-1", "00000001")).toBe("compartilhado");
    expect(navigator.share).toHaveBeenCalledWith({ files: [expect.objectContaining({ name: "ingresso-ORD-1-00000001.pdf", type: "application/pdf" })] });
    vi.stubGlobal("navigator", { canShare: () => false, share: vi.fn() });
    expect(await compartilharVoucherPedido("ev-1", "ped-1")).toBe("baixado");
    expect(navigator.share).not.toHaveBeenCalled();
    expect(cliques).toEqual(["ingressos-ORD-1.pdf"]);
  });

  it("cancelar a folha de compartilhamento não é erro", async () => {
    vi.stubGlobal("navigator", { canShare: () => true, share: vi.fn().mockRejectedValue(new DOMException("x", "AbortError")) });
    expect(await compartilharVoucherPedido("ev-1", "ped-1")).toBe("cancelado");
    expect(cliques).toEqual([]);
  });

  it("compartilhamento recusado pelo navegador vira download do mesmo arquivo", async () => {
    vi.stubGlobal("navigator", { canShare: () => true, share: vi.fn().mockRejectedValue(new DOMException("x", "NotAllowedError")) });
    expect(await compartilharVoucherPedido("ev-1", "ped-1")).toBe("baixado");
    expect(cliques).toEqual(["ingressos-ORD-1.pdf"]);
    expect(gerarPdfIngressos).toHaveBeenCalledTimes(1);
  });

  it("reconhece NotAllowedError também em Error comum", async () => {
    const erro = Object.assign(new Error("x"), { name: "NotAllowedError" });
    vi.stubGlobal("navigator", { canShare: () => true, share: vi.fn().mockRejectedValue(erro) });
    expect(await compartilharVoucherPedido("ev-1", "ped-1")).toBe("baixado");
    expect(cliques).toEqual(["ingressos-ORD-1.pdf"]);
  });

  it("repassa outros erros do compartilhamento", async () => {
    vi.stubGlobal("navigator", { canShare: () => true, share: vi.fn().mockRejectedValue(new Error("falhou")) });
    await expect(compartilharVoucherPedido("ev-1", "ped-1")).rejects.toThrow("falhou");
  });

  it("ingresso ausente no voucher lança erro sem gerar PDF", async () => {
    await expect(baixarVoucher("ev-1", "ped-1", "99999999")).rejects.toThrow("Ingresso não encontrado no pedido");
    await expect(compartilharVoucherPedido("ev-1", "ped-1", "99999999")).rejects.toThrow("Ingresso não encontrado no pedido");
    expect(gerarPdfIngressos).not.toHaveBeenCalled();
  });
});
