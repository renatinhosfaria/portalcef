// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PedidoAdminResumo } from "@essencia/shared/types";
import { corrigirContatoPedido } from "./api-pedidos";
import { CorrigirContato } from "./corrigir-contato";

vi.mock("./api-pedidos", () => ({ corrigirContatoPedido: vi.fn() }));

const pedido: PedidoAdminResumo = {
  id: "ped-1",
  orderNumber: "PED1",
  status: "CONFIRMADO",
  sessionId: "ses-1",
  sessionStartsAt: new Date("2026-12-07T19:00:00Z"),
  buyerName: "Marta Souza",
  buyerEmail: "marta@exemplo.com",
  buyerPhone: "34999990000",
  totalCents: 5000,
  confirmedAt: null,
  ingressos: [],
};

afterEach(() => { cleanup(); vi.clearAllMocks(); });

function renderizar(aoSalvar = vi.fn(), aoCancelar = vi.fn()) {
  render(<CorrigirContato eventId="ev-1" pedido={pedido} aoSalvar={aoSalvar} aoCancelar={aoCancelar} />);
  return { aoSalvar, aoCancelar };
}

const campo = (nome: string) => screen.getByLabelText(nome) as HTMLInputElement;
const botaoSalvar = () => screen.getByRole("button", { name: "Salvar correção" }) as HTMLButtonElement;

describe("CorrigirContato", () => {
  it("abre com e-mail e telefone atuais e motivo vazio", () => {
    renderizar();
    expect(campo("E-mail").value).toBe("marta@exemplo.com");
    expect(campo("Telefone").value).toBe("34999990000");
    expect(campo("Motivo").value).toBe("");
  });

  it("envia os três campos e chama aoSalvar com o pedido devolvido", async () => {
    const atualizado = { ...pedido, buyerEmail: "nova@exemplo.com" };
    vi.mocked(corrigirContatoPedido).mockResolvedValue(atualizado);
    const { aoSalvar } = renderizar();
    fireEvent.change(campo("E-mail"), { target: { value: "  nova@exemplo.com  " } });
    fireEvent.change(campo("Motivo"), { target: { value: " Erro de digitação " } });
    fireEvent.click(botaoSalvar());
    await waitFor(() => expect(aoSalvar).toHaveBeenCalledWith(atualizado));
    expect(corrigirContatoPedido).toHaveBeenCalledWith("ev-1", "ped-1", {
      email: "nova@exemplo.com",
      phone: "34999990000",
      motivo: "Erro de digitação",
    });
  });

  it("não envia sem motivo e mostra a mensagem de validação", () => {
    renderizar();
    fireEvent.click(botaoSalvar());
    expect(screen.getByText("Informe o motivo da correção.")).toBeTruthy();
    expect(corrigirContatoPedido).not.toHaveBeenCalled();
  });

  it("mostra o erro da API e mantém o que foi digitado", async () => {
    vi.mocked(corrigirContatoPedido).mockRejectedValue(new Error("Pedido não encontrado"));
    const { aoSalvar } = renderizar();
    fireEvent.change(campo("E-mail"), { target: { value: "outra@exemplo.com" } });
    fireEvent.change(campo("Motivo"), { target: { value: "Troca de e-mail" } });
    fireEvent.click(botaoSalvar());
    expect(await screen.findByText("Pedido não encontrado")).toBeTruthy();
    expect(campo("E-mail").value).toBe("outra@exemplo.com");
    expect(campo("Motivo").value).toBe("Troca de e-mail");
    expect(aoSalvar).not.toHaveBeenCalled();
  });

  it("desabilita Salvar enquanto envia", async () => {
    let concluir: (valor: PedidoAdminResumo) => void = () => {};
    vi.mocked(corrigirContatoPedido).mockReturnValue(new Promise((resolver) => { concluir = resolver; }));
    renderizar();
    fireEvent.change(campo("Motivo"), { target: { value: "Troca de e-mail" } });
    fireEvent.click(botaoSalvar());
    await waitFor(() => expect(botaoSalvar().disabled).toBe(true));
    concluir(pedido);
    await waitFor(() => expect(botaoSalvar().disabled).toBe(false));
  });
});
