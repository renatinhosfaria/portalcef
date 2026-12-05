import { describe, expect, it } from "vitest";
import { confirmarCheckinSchema, consultarCheckinSchema, reentradaCheckinSchema } from "./eventos";

const sessaoId = "11111111-1111-4111-8111-111111111111";
const ingressoId = "22222222-2222-4222-8222-222222222222";

describe("consultarCheckinSchema", () => {
  it("aceita só o qr e apara", () => {
    expect(consultarCheckinSchema.parse({ sessaoId, qr: " abc " })).toEqual({ sessaoId, qr: "abc" });
  });
  it("aceita só o número e apara", () => {
    expect(consultarCheckinSchema.parse({ sessaoId, numero: " AB12CD34 " })).toEqual({ sessaoId, numero: "AB12CD34" });
  });
  it.each([
    ["qr e número juntos", { sessaoId, qr: "abc", numero: "AB12CD34" }],
    ["nenhum dos dois", { sessaoId }],
    ["qr só com espaços", { sessaoId, qr: "  " }],
    ["sessaoId que não é uuid", { sessaoId: "123", qr: "abc" }],
    ["campo extra", { sessaoId, qr: "abc", extra: 1 }],
    ["qr acima de 2000 caracteres", { sessaoId, qr: "a".repeat(2001) }],
    ["número acima de 20 caracteres", { sessaoId, numero: "a".repeat(21) }],
  ])("recusa %s", (_caso, corpo) => {
    expect(consultarCheckinSchema.safeParse(corpo).success).toBe(false);
  });
});

describe("confirmarCheckinSchema", () => {
  it("aceita corpo válido", () => {
    expect(confirmarCheckinSchema.parse({ sessaoId, ingressoId })).toEqual({ sessaoId, ingressoId });
  });
  it.each([
    ["ingressoId que não é uuid", { sessaoId, ingressoId: "x" }],
    ["campo extra", { sessaoId, ingressoId, extra: 1 }],
  ])("recusa %s", (_caso, corpo) => {
    expect(confirmarCheckinSchema.safeParse(corpo).success).toBe(false);
  });
});

describe("reentradaCheckinSchema", () => {
  it("apara o motivo", () => {
    expect(reentradaCheckinSchema.parse({ sessaoId, ingressoId, motivo: " saiu e voltou " }).motivo).toBe("saiu e voltou");
  });
  it.each([
    ["motivo curto", { sessaoId, ingressoId, motivo: " ab " }],
    ["motivo com 201 caracteres", { sessaoId, ingressoId, motivo: "a".repeat(201) }],
    ["motivo ausente", { sessaoId, ingressoId }],
  ])("recusa %s", (_caso, corpo) => {
    expect(reentradaCheckinSchema.safeParse(corpo).success).toBe(false);
  });
  it("aceita motivo com 200 caracteres", () => {
    expect(reentradaCheckinSchema.safeParse({ sessaoId, ingressoId, motivo: "a".repeat(200) }).success).toBe(true);
  });
});
