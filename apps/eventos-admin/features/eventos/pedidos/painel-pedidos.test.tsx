// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PedidoAdminResumo } from "@essencia/shared/types";
import { formatarDataHoraExtenso } from "@essencia/shared/eventos/datas";
import { formatarValorIngresso } from "@essencia/shared/eventos/ingresso";
import { listarPedidos } from "./api-pedidos";
import { baixarVoucher, compartilharVoucherPedido } from "./voucher-pedido";
import { PainelPedidos } from "./painel-pedidos";

vi.mock("./api-pedidos", () => ({ listarPedidos: vi.fn() }));
vi.mock("./voucher-pedido", () => ({ baixarVoucher: vi.fn(), compartilharVoucherPedido: vi.fn() }));
vi.mock("./corrigir-contato", () => ({
  CorrigirContato: ({ pedido, aoSalvar, aoCancelar }: { pedido: PedidoAdminResumo; aoSalvar: (p: PedidoAdminResumo) => void; aoCancelar: () => void }) => (
    <div>
      <button type="button" onClick={() => aoSalvar({ ...pedido, buyerEmail: "novo@exemplo.com" })}>Salvar correção</button>
      <button type="button" onClick={aoCancelar}>Cancelar</button>
    </div>
  ),
}));

const SESSAO = "2026-12-07T19:00:00.000Z";
const COMPRA = "2026-12-01T13:30:00.000Z";

const pedido = (id: string, orderNumber: string, buyerName: string | null, extra: Partial<PedidoAdminResumo> = {}): PedidoAdminResumo => ({
  id,
  orderNumber,
  status: "CONFIRMADO",
  sessionId: "ses-1",
  sessionStartsAt: SESSAO as unknown as Date,
  buyerName,
  buyerEmail: `${id}@exemplo.com`,
  buyerPhone: "(34) 99999-1234",
  totalCents: 9000,
  confirmedAt: COMPRA as unknown as Date,
  ingressos: [{ numero: `ZZZZ000${id}`, participantName: `Convidado ${id}`, studentName: `Aluna ${id}`, rowLabel: "C", seatNumber: "5", ticketTypeName: "Inteira", status: "EMITIDO" }],
  ...extra,
});

const tres = [
  pedido("3", "PED3", "Carla Lima"),
  pedido("1", "PED1", "Ana Souza", {
    ingressos: [
      { numero: "ABCD0001", participantName: "João Souza", studentName: "Bia", rowLabel: "A", seatNumber: "12", ticketTypeName: "Inteira", status: "EMITIDO" },
      { numero: "EFGH0002", participantName: "Maria Souza", studentName: null, rowLabel: "B", seatNumber: "3", ticketTypeName: "Meia", status: "USADO" },
    ],
  }),
  pedido("2", "PED2", "Bruno Dias"),
];

const PLACEHOLDER = "Buscar por nome, aluna, e-mail, telefone, pedido ou ingresso";

async function renderizar(): Promise<void> {
  render(<PainelPedidos eventId="ev-1" />);
  await waitFor(() => expect(screen.queryByText("Carregando pedidos…")).toBeNull());
}

const cartao = (numero: string) => screen.getByRole("article", { name: `Pedido ${numero}` });

beforeEach(() => {
  vi.mocked(listarPedidos).mockResolvedValue(tres);
  vi.mocked(baixarVoucher).mockResolvedValue(undefined);
  vi.mocked(compartilharVoucherPedido).mockResolvedValue("compartilhado");
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("PainelPedidos", () => {
  it("lista em ordem alfabética e mostra o contador", async () => {
    await renderizar();
    expect(screen.getByText("3 de 3 pedidos pagos")).toBeTruthy();
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["Pedido PED1", "Pedido PED2", "Pedido PED3"]);
    fireEvent.change(screen.getByPlaceholderText(PLACEHOLDER), { target: { value: "bruno" } });
    expect(screen.getByText("1 de 3 pedidos pagos")).toBeTruthy();
  });

  it("mostra o cartão completo", async () => {
    await renderizar();
    const c = within(cartao("PED1"));
    expect(c.getByText("PED1")).toBeTruthy();
    expect(c.getByText(formatarDataHoraExtenso(SESSAO))).toBeTruthy();
    expect(c.getByText(formatarDataHoraExtenso(COMPRA))).toBeTruthy();
    expect(c.getByText(formatarValorIngresso(9000))).toBeTruthy();
    expect(c.getByText("1@exemplo.com")).toBeTruthy();
    expect(c.getByText("(34) 99999-1234")).toBeTruthy();
    expect(c.getByText("ABCD-0001")).toBeTruthy();
    expect(c.getByText("João Souza")).toBeTruthy();
    expect(c.getByText("Bia")).toBeTruthy();
    expect(c.getByText("A12")).toBeTruthy();
    expect(c.getAllByText("Usado")).toHaveLength(1);
    expect(within(cartao("PED2")).queryByText("Usado")).toBeNull();
  });

  it("pedido sem contato mostra —", async () => {
    vi.mocked(listarPedidos).mockResolvedValue([pedido("9", "PED9", null, { buyerEmail: null, buyerPhone: null, confirmedAt: null })]);
    await renderizar();
    expect(within(cartao("PED9")).getAllByText("—").length).toBeGreaterThanOrEqual(4);
  });

  it("estados de vazio e de busca sem resultado", async () => {
    vi.mocked(listarPedidos).mockResolvedValue([]);
    await renderizar();
    expect(screen.getByText("Nenhum pedido pago neste evento ainda.")).toBeTruthy();
    cleanup();
    vi.mocked(listarPedidos).mockResolvedValue(tres);
    await renderizar();
    fireEvent.change(screen.getByPlaceholderText(PLACEHOLDER), { target: { value: "xyz" } });
    expect(screen.getByText("Nenhum pedido encontrado para «xyz».")).toBeTruthy();
  });

  it("erro ao carregar oferece Tentar de novo e recarrega", async () => {
    vi.mocked(listarPedidos).mockRejectedValueOnce(new Error("falha"));
    await renderizar();
    expect(screen.getByRole("alert").textContent).toContain("Não foi possível carregar os pedidos.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(screen.getByText("3 de 3 pedidos pagos")).toBeTruthy());
    expect(listarPedidos).toHaveBeenCalledTimes(2);
  });

  it("Baixar PDF do pedido e de um ingresso chamam baixarVoucher com e sem número", async () => {
    await renderizar();
    fireEvent.click(within(cartao("PED1")).getAllByRole("button", { name: "Baixar PDF" }).at(-1)!);
    await waitFor(() => expect(baixarVoucher).toHaveBeenCalledWith("ev-1", "1", undefined));
    await waitFor(() => expect(within(cartao("PED1")).queryByText("Preparando…")).toBeNull());
    fireEvent.click(within(cartao("PED1")).getAllByRole("button", { name: "Baixar PDF" })[0]!);
    await waitFor(() => expect(baixarVoucher).toHaveBeenCalledWith("ev-1", "1", "ABCD0001"));
    await waitFor(() => expect(within(cartao("PED1")).queryByText("Preparando…")).toBeNull());
  });

  it("Compartilhar que caiu no download mostra o aviso do WhatsApp", async () => {
    vi.mocked(compartilharVoucherPedido).mockResolvedValue("baixado");
    await renderizar();
    fireEvent.click(within(cartao("PED2")).getAllByRole("button", { name: "Compartilhar" }).at(-1)!);
    await waitFor(() => expect(within(cartao("PED2")).getByText("O PDF foi baixado. Anexe o arquivo na conversa do WhatsApp.")).toBeTruthy());
    expect(screen.queryAllByText(/O PDF foi baixado/)).toHaveLength(1);
  });

  it("Compartilhar cancelado não mostra aviso nem erro", async () => {
    vi.mocked(compartilharVoucherPedido).mockResolvedValue("cancelado");
    await renderizar();
    fireEvent.click(within(cartao("PED2")).getAllByRole("button", { name: "Compartilhar" }).at(-1)!);
    await waitFor(() => expect(compartilharVoucherPedido).toHaveBeenCalledWith("ev-1", "2", undefined));
    await waitFor(() => expect(within(cartao("PED2")).queryByText("Preparando…")).toBeNull());
    expect(screen.queryByText(/O PDF foi baixado/)).toBeNull();
    expect(screen.queryByText(/Não foi possível gerar o PDF/)).toBeNull();
  });

  it("clique repetido enquanto prepara gera um PDF só", async () => {
    let resolver: () => void = () => undefined;
    vi.mocked(baixarVoucher).mockImplementation(() => new Promise<void>((resolve) => { resolver = resolve; }));
    await renderizar();
    const botao = within(cartao("PED2")).getAllByRole("button", { name: "Baixar PDF" }).at(-1)!;
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(baixarVoucher).toHaveBeenCalledTimes(1);
    const preparando = within(cartao("PED2")).getAllByRole("button", { name: "Preparando…" }) as HTMLButtonElement[];
    expect(preparando.length).toBeGreaterThanOrEqual(2);
    expect(preparando.every((b) => b.disabled)).toBe(true);
    resolver();
    await waitFor(() => expect(within(cartao("PED2")).queryByText("Preparando…")).toBeNull());
  });

  it("erro no PDF aparece só no cartão afetado", async () => {
    vi.mocked(baixarVoucher).mockRejectedValue(new Error("falha"));
    await renderizar();
    fireEvent.click(within(cartao("PED2")).getAllByRole("button", { name: "Baixar PDF" }).at(-1)!);
    await waitFor(() => expect(within(cartao("PED2")).getByText("Não foi possível gerar o PDF. Tente de novo.")).toBeTruthy());
    expect(within(cartao("PED1")).queryByText(/Não foi possível gerar o PDF/)).toBeNull();
  });

  it("correção salva substitui o cartão pelo pedido devolvido", async () => {
    await renderizar();
    fireEvent.click(within(cartao("PED2")).getByRole("button", { name: "Corrigir contato" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar correção" }));
    await waitFor(() => expect(within(cartao("PED2")).getByText("novo@exemplo.com")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Salvar correção" })).toBeNull();
    expect(within(cartao("PED1")).queryByText("novo@exemplo.com")).toBeNull();
  });
});
