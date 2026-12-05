// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CartaoCheckin } from "@essencia/shared/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CartaoCheckIn } from "./cartao-check-in";

const ingresso = {
  id: "i1",
  numero: "K7Q482MX",
  participantName: "Maria Souza",
  studentName: "Ana Souza",
  rowLabel: "B",
  seatNumber: "12",
  ticketTypeName: "Inteira",
  orderNumber: "PED-0042",
};

function montar(cartao: CartaoCheckin, extra: { enviando?: boolean; erro?: string | null } = {}) {
  const props = {
    aoConfirmar: vi.fn(),
    aoLiberarReentrada: vi.fn(),
    aoFechar: vi.fn(),
  };
  render(<CartaoCheckIn cartao={cartao} enviando={extra.enviando ?? false} erro={extra.erro ?? null} {...props} />);
  return props;
}

afterEach(() => cleanup());

describe("CartaoCheckIn", () => {
  it("VALIDO mostra título, dados do ingresso e as ações", () => {
    const props = montar({ situacao: "VALIDO", ingresso });
    expect(screen.getByText("Ingresso válido")).toBeTruthy();
    expect(screen.getByText("Maria Souza")).toBeTruthy();
    expect(screen.getByText("Ana Souza")).toBeTruthy();
    expect(screen.getByText("Fila B · Lugar 12")).toBeTruthy();
    expect(screen.getByText("Inteira")).toBeTruthy();
    expect(screen.getByText("K7Q4-82MX")).toBeTruthy();
    expect(screen.getByText("Pedido PED-0042")).toBeTruthy();
    expect(document.querySelector("[data-situacao='VALIDO']")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    expect(props.aoConfirmar).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(props.aoFechar).toHaveBeenCalledOnce();
  });

  it("omite a linha da aluna quando não há aluna", () => {
    montar({ situacao: "VALIDO", ingresso: { ...ingresso, studentName: null } });
    expect(screen.queryByText("Ana Souza")).toBeNull();
  });

  it("JA_UTILIZADO mostra quem registrou a entrada", () => {
    montar({
      situacao: "JA_UTILIZADO",
      ingresso,
      ultimaEntrada: { em: "2026-12-06T22:12:00Z", porNome: "Renata", tipo: "VALIDO" },
    });
    expect(screen.getByText("Já utilizado")).toBeTruthy();
    expect(screen.getByText("Entrou às 19h12, registrado por Renata")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Liberar reentrada" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Fechar" })).toBeTruthy();
  });

  it("JA_UTILIZADO em reentrada mostra 'Reentrada às'", () => {
    montar({
      situacao: "JA_UTILIZADO",
      ingresso,
      ultimaEntrada: { em: "2026-12-06T22:12:00Z", porNome: "Renata", tipo: "REENTRADA" },
    });
    expect(screen.getByText("Reentrada às 19h12, registrado por Renata")).toBeTruthy();
  });

  it("JA_UTILIZADO sem última entrada mostra só o título", () => {
    montar({ situacao: "JA_UTILIZADO", ingresso });
    expect(screen.getByText("Já utilizado")).toBeTruthy();
    expect(screen.queryByText(/registrado por/)).toBeNull();
  });

  it("OUTRA_SESSAO mostra a sessão do ingresso e só Fechar", () => {
    montar({
      situacao: "OUTRA_SESSAO",
      ingresso,
      sessaoDoIngresso: { id: "s2", startsAt: "2026-12-07T19:00:00Z" },
    });
    expect(screen.getByText("Ingresso de outra sessão")).toBeTruthy();
    expect(screen.getByText("Este ingresso é para Segunda 07/12, 16h")).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Fechar"]);
  });

  it.each([
    ["CANCELADO", "Ingresso cancelado"],
    ["ESTORNADO", "Pedido estornado"],
  ] as const)("%s mostra título e só Fechar", (situacao, titulo) => {
    montar({ situacao, ingresso });
    expect(screen.getByText(titulo)).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Fechar"]);
  });

  it.each([
    ["QR_INVALIDO", "QR code não reconhecido"],
    ["NUMERO_INEXISTENTE", "Nenhum ingresso com esse número"],
    ["OUTRO_EVENTO", "Este ingresso não é deste evento"],
  ] as const)("NAO_ENCONTRADO com %s mostra o texto do motivo", (motivo, texto) => {
    montar({ situacao: "NAO_ENCONTRADO", motivoNaoEncontrado: motivo });
    expect(screen.getByText(texto)).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Fechar"]);
  });

  it("NAO_ENCONTRADO sem motivo usa texto genérico", () => {
    montar({ situacao: "NAO_ENCONTRADO" });
    expect(screen.getByText("Ingresso não encontrado")).toBeTruthy();
  });

  it("mostra o aviso de estorno parcial", () => {
    montar({ situacao: "VALIDO", ingresso, estornoParcialCents: 4500 });
    expect(screen.getByText("Este pedido teve estorno de R$ 45,00, confira com a administração")).toBeTruthy();
  });

  it("não mostra aviso de estorno sem valor estornado", () => {
    montar({ situacao: "VALIDO", ingresso });
    expect(screen.queryByText(/teve estorno/)).toBeNull();
  });

  it("reentrada exige motivo de 3 a 200 caracteres depois do trim", () => {
    const props = montar({ situacao: "JA_UTILIZADO", ingresso });
    expect(screen.queryByLabelText("Motivo")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Liberar reentrada" }));
    const campo = screen.getByLabelText("Motivo") as HTMLInputElement;
    expect(campo.maxLength).toBe(200);
    const confirmar = screen.getByRole("button", { name: "Confirmar reentrada" }) as HTMLButtonElement;
    fireEvent.change(campo, { target: { value: " ab " } });
    expect(confirmar.disabled).toBe(true);
    fireEvent.click(confirmar);
    expect(props.aoLiberarReentrada).not.toHaveBeenCalled();
    fireEvent.change(campo, { target: { value: "  saiu para o banheiro " } });
    expect(confirmar.disabled).toBe(false);
    fireEvent.click(confirmar);
    expect(props.aoLiberarReentrada).toHaveBeenCalledWith("saiu para o banheiro");
  });

  it("enviando desabilita os botões que enviam", () => {
    const props = montar({ situacao: "VALIDO", ingresso }, { enviando: true });
    const confirmar = screen.getByRole("button", { name: "Confirmar entrada" }) as HTMLButtonElement;
    expect(confirmar.disabled).toBe(true);
    fireEvent.click(confirmar);
    expect(props.aoConfirmar).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("enviando desabilita Confirmar reentrada", () => {
    const props = montar({ situacao: "JA_UTILIZADO", ingresso }, { enviando: true });
    fireEvent.click(screen.getByRole("button", { name: "Liberar reentrada" }));
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "saiu para o banheiro" } });
    const confirmar = screen.getByRole("button", { name: "Confirmar reentrada" }) as HTMLButtonElement;
    expect(confirmar.disabled).toBe(true);
    fireEvent.click(confirmar);
    expect(props.aoLiberarReentrada).not.toHaveBeenCalled();
  });

  it("mostra o erro dentro do cartão, anunciado como alerta", () => {
    montar({ situacao: "VALIDO", ingresso }, { erro: "Sem conexão. Tente de novo." });
    expect(screen.getByRole("alert").textContent).toBe("Sem conexão. Tente de novo.");
  });

  describe("troca de cartão", () => {
    const acoes = { aoConfirmar: vi.fn(), aoLiberarReentrada: vi.fn(), aoFechar: vi.fn() };

    function abrirReentrada(cartao: CartaoCheckin) {
      const resultado = render(<CartaoCheckIn cartao={cartao} enviando={false} erro={null} {...acoes} />);
      fireEvent.click(screen.getByRole("button", { name: "Liberar reentrada" }));
      fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "saiu para o banheiro" } });
      return resultado;
    }

    it("descarta o motivo e fecha o campo quando chega outro cartão", () => {
      const a: CartaoCheckin = { situacao: "JA_UTILIZADO", ingresso };
      const b: CartaoCheckin = { situacao: "JA_UTILIZADO", ingresso: { ...ingresso, id: "i2", numero: "AAAA1111" } };
      const { rerender } = abrirReentrada(a);
      rerender(<CartaoCheckIn cartao={b} enviando={false} erro={null} {...acoes} />);
      expect(screen.queryByLabelText("Motivo")).toBeNull();
      expect(screen.queryByRole("button", { name: "Confirmar reentrada" })).toBeNull();
      expect(screen.getByRole("button", { name: "Liberar reentrada" })).toBeTruthy();
    });

    it("mantém o campo e o motivo quando só o erro muda no mesmo cartão", () => {
      const a: CartaoCheckin = { situacao: "JA_UTILIZADO", ingresso };
      const { rerender } = abrirReentrada(a);
      rerender(<CartaoCheckIn cartao={a} enviando={false} erro="Sem conexão. Tente de novo." {...acoes} />);
      expect((screen.getByLabelText("Motivo") as HTMLInputElement).value).toBe("saiu para o banheiro");
      expect(screen.getByRole("alert").textContent).toBe("Sem conexão. Tente de novo.");
    });
  });
});
