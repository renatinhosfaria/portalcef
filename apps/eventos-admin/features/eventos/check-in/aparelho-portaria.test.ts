// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

async function carregar() {
  return import("./aparelho-portaria");
}

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("obterAparelho", () => {
  it("grava 32 caracteres hexadecimais e devolve o mesmo valor na segunda chamada", async () => {
    const { CHAVE_APARELHO, obterAparelho } = await carregar();
    const primeiro = obterAparelho();
    expect(primeiro).toMatch(/^[0-9a-f]{32}$/);
    expect(localStorage.getItem(CHAVE_APARELHO)).toBe(primeiro);
    expect(obterAparelho()).toBe(primeiro);
  });

  it("devolve o valor já gravado", async () => {
    const { CHAVE_APARELHO, obterAparelho } = await carregar();
    localStorage.setItem(CHAVE_APARELHO, "a".repeat(32));
    expect(obterAparelho()).toBe("a".repeat(32));
  });

  it("com o localStorage falhando, devolve um valor válido e estável no mesmo carregamento", async () => {
    const { obterAparelho } = await carregar();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    const primeiro = obterAparelho();
    expect(primeiro).toMatch(/^[0-9a-f]{32}$/);
    expect(obterAparelho()).toBe(primeiro);
  });
});
