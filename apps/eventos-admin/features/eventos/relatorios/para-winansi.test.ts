import { describe, expect, it } from "vitest";
import { paraWinAnsi } from "./para-winansi";

describe("paraWinAnsi", () => {
  it("remove o emoji e junta o espaço que sobra", () => {
    expect(paraWinAnsi("Natal ✨ 2026")).toBe("Natal 2026");
  });

  it("devolve vazio para um título só de emojis", () => {
    expect(paraWinAnsi("✨🎄🎅")).toBe("");
  });

  it("remove emoji composto por mais de um ponto de código", () => {
    expect(paraWinAnsi("Festa 👨‍👩‍👧 junina")).toBe("Festa junina");
  });

  it("mantém acentos do português, travessão, parênteses e valores em reais", () => {
    const texto = "Espetáculo de Ação — Cartão (-) R$ 1.234,56 – ok “aspas” …";
    expect(paraWinAnsi(texto)).toBe(texto);
  });

  it("mantém os extras do CP1252 e apara as pontas", () => {
    expect(paraWinAnsi("  € ‚ƒ„… †‡ˆ‰ Š‹Œ Ž ‘’“” •–— ˜™ š›œ žŸ  ")).toBe("€ ‚ƒ„… †‡ˆ‰ Š‹Œ Ž ‘’“” •–— ˜™ š›œ žŸ");
  });

  it("troca o símbolo de menos (U+2212), que o PDF não tem, por hífen", () => {
    expect(paraWinAnsi("R$ −2,49")).toBe("R$ -2,49");
  });
});
