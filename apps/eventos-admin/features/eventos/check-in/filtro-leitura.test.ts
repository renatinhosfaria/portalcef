import { describe, expect, it } from "vitest";
import { criarFiltroLeitura, JANELA_REPETICAO_MS } from "./filtro-leitura";

describe("filtro de leitura", () => {
  it("usa janela de 2000 ms", () => {
    expect(JANELA_REPETICAO_MS).toBe(2000);
  });

  it("aceita um código novo", () => {
    expect(criarFiltroLeitura().aceitar("A", 0)).toBe(true);
  });

  it("recusa repetição enquanto o código segue à vista e libera depois que sumiu", () => {
    const filtro = criarFiltroLeitura();
    filtro.marcar("A", 0);
    expect(filtro.aceitar("A", 1500)).toBe(false);
    expect(filtro.aceitar("A", 3400)).toBe(false);
    expect(filtro.aceitar("A", 5500)).toBe(true);
  });

  it("aceita outro código mesmo dentro da janela", () => {
    const filtro = criarFiltroLeitura();
    filtro.marcar("A", 0);
    expect(filtro.aceitar("B", 100)).toBe(true);
  });
});
