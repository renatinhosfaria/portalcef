import { afterEach, describe, expect, it, vi } from "vitest";
import { tocarBipe } from "./bipe";

describe("bipe", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("não lança sem AudioContext", () => {
    expect(() => tocarBipe("erro")).not.toThrow();
    expect(() => tocarBipe("sucesso")).not.toThrow();
  });

  it("não lança quando o AudioContext falha", () => {
    vi.stubGlobal("AudioContext", function () {
      throw new Error("bloqueado");
    });
    expect(() => tocarBipe("sucesso")).not.toThrow();
  });
});
