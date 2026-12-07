// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { criarClientePortaria, propsRecebidas } = vi.hoisted(() => ({
  criarClientePortaria: vi.fn(() => ({ id: "cliente" })),
  propsRecebidas: [] as Array<Record<string, unknown>>,
}));

vi.mock("./api-portaria", () => ({ criarClientePortaria }));
vi.mock("./aparelho-portaria", () => ({ obterAparelho: () => "aparelho-abc" }));
vi.mock("./tela-check-in", () => ({
  TelaCheckIn: (props: { onLinkEncerrado: () => void }) => {
    propsRecebidas.push(props as unknown as Record<string, unknown>);
    return (
      <div data-testid="tela-check-in">
        <button onClick={props.onLinkEncerrado}>simular encerrado</button>
      </div>
    );
  },
}));

import { MSG_LINK_ENCERRADO, TelaPortaria } from "./tela-portaria";

afterEach(() => {
  cleanup();
  criarClientePortaria.mockClear();
  propsRecebidas.length = 0;
});

describe("TelaPortaria", () => {
  it("cria o cliente com o código e o aparelho e abre a tela no modo portaria", () => {
    render(<TelaPortaria codigo="abc123" />);
    expect(criarClientePortaria).toHaveBeenCalledWith("abc123", "aparelho-abc");
    expect(propsRecebidas[0]).toMatchObject({ modo: "PORTARIA" });
    expect(screen.getByTestId("tela-check-in")).toBeTruthy();
  });

  it("mantém o mesmo cliente entre renders", () => {
    const { rerender } = render(<TelaPortaria codigo="abc123" />);
    rerender(<TelaPortaria codigo="abc123" />);
    expect(criarClientePortaria).toHaveBeenCalledTimes(1);
  });

  it("troca a tela inteira pela mensagem quando o link encerra", () => {
    render(<TelaPortaria codigo="abc123" />);
    fireEvent.click(screen.getByText("simular encerrado"));
    expect(screen.getByText(MSG_LINK_ENCERRADO)).toBeTruthy();
    expect(screen.queryByTestId("tela-check-in")).toBeNull();
  });
});
