import { describe, expect, it } from "vitest";
import type { SessaoCheckin } from "@essencia/shared/types";
import { escolherSessaoInicial, formatarSessaoCurta } from "./sessoes-check-in";

function sessao(id: string, startsAt: string, endsAt: string): SessaoCheckin {
  return { id, startsAt, endsAt, status: "PUBLICADA", entraram: 0, total: 0 };
}

describe("escolherSessaoInicial", () => {
  const agora = new Date("2026-12-06T20:00:00Z"); // 17h em São Paulo

  it("escolhe a única sessão mesmo em outro dia", () => {
    const unica = sessao("a", "2026-12-20T22:00:00Z", "2026-12-20T23:00:00Z");
    expect(escolherSessaoInicial([unica], agora)).toBe("a");
  });

  it("entre duas de hoje, pula a já terminada", () => {
    const sessoes = [
      sessao("tarde", "2026-12-06T18:00:00Z", "2026-12-06T19:00:00Z"), // 15h-16h
      sessao("noite", "2026-12-06T22:00:00Z", "2026-12-06T23:00:00Z"), // 19h-20h
    ];
    expect(escolherSessaoInicial(sessoes, agora)).toBe("noite");
  });

  it("com todas de hoje terminadas, escolhe a última", () => {
    const sessoes = [
      sessao("a", "2026-12-06T12:00:00Z", "2026-12-06T13:00:00Z"),
      sessao("b", "2026-12-06T15:00:00Z", "2026-12-06T16:00:00Z"),
    ];
    expect(escolherSessaoInicial(sessoes, agora)).toBe("b");
  });

  it("sem sessão hoje, devolve null", () => {
    const sessoes = [
      sessao("a", "2026-12-05T22:00:00Z", "2026-12-05T23:00:00Z"),
      sessao("b", "2026-12-07T22:00:00Z", "2026-12-07T23:00:00Z"),
    ];
    expect(escolherSessaoInicial(sessoes, agora)).toBeNull();
  });

  it("sem sessões, devolve null", () => {
    expect(escolherSessaoInicial([], agora)).toBeNull();
  });

  it("virada de dia: 02:30Z do dia 07 ainda é dia 06 em São Paulo", () => {
    const sessoes = [
      sessao("ontem", "2026-12-05T22:00:00Z", "2026-12-05T23:00:00Z"),
      sessao("hoje", "2026-12-07T02:30:00Z", "2026-12-07T04:00:00Z"),
    ];
    expect(escolherSessaoInicial(sessoes, agora)).toBe("hoje");
  });
});

describe("formatarSessaoCurta", () => {
  it("mostra dia da semana, data e hora no fuso de São Paulo", () => {
    expect(formatarSessaoCurta("2026-12-06T22:00:00Z")).toBe("Domingo 06/12, 19h");
  });

  it("inclui os minutos quando existem", () => {
    expect(formatarSessaoCurta("2026-12-06T22:30:00Z")).toBe("Domingo 06/12, 19h30");
  });
});
