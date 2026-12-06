// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MobileDrawer } from "./mobile-drawer";

describe("MobileDrawer", () => {
  afterEach(cleanup);

  it("abre com foco, fecha com Escape e mantém o foco dentro do menu", () => {
    render(
      <MobileDrawer title="Menu principal">
        <a href="/usuarios">Usuários</a>
        <button type="button">Sair</button>
      </MobileDrawer>,
    );

    const abrir = screen.getByRole("button", { name: "Abrir menu" });
    fireEvent.click(abrir);

    const dialogo = screen.getByRole("dialog", { name: "Menu principal" });
    expect(dialogo).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Fechar menu" }));

    fireEvent.keyDown(dialogo, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Sair" }));

    fireEvent.keyDown(dialogo, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(abrir);
  });

  it("desenha a gaveta direto no body, fora da barra do topo", () => {
    // A barra do topo do Shell tem backdrop-blur e sticky z-10: dentro dela, o
    // "fixed inset-0" da gaveta fica com a altura da barra e o <main> pinta por cima.
    render(
      <header className="sticky top-0 z-10 backdrop-blur-md">
        <MobileDrawer title="Menu principal">
          <a href="/usuarios">Usuários</a>
        </MobileDrawer>
      </header>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));

    const dialogo = screen.getByRole("dialog", { name: "Menu principal" });
    expect(dialogo.closest("header")).toBeNull();
    expect(dialogo.parentElement?.parentElement).toBe(document.body);
  });

  it("a gaveta aparece em toda largura em que o botão de abrir aparece", () => {
    render(
      <MobileDrawer title="Menu principal">
        <a href="/usuarios">Usuários</a>
      </MobileDrawer>,
    );

    const abrir = screen.getByRole("button", { name: "Abrir menu" });
    fireEvent.click(abrir);

    const camada = screen.getByRole("dialog", { name: "Menu principal" }).parentElement;
    expect(abrir.className).toContain("lg:hidden");
    expect(camada?.className).toContain("lg:hidden");
    expect(camada?.className).not.toContain("sm:hidden");
  });
});
