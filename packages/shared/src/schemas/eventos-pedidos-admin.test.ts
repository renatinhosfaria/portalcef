import { describe, expect, it } from "vitest";
import { corrigirContatoPedidoSchema } from "./eventos";

const valido = { email: " Ana@Exemplo.com ", phone: " (34) 99999-1234 ", motivo: " e-mail digitado errado " };

describe("corrigirContatoPedidoSchema", () => {
  it("aceita e apara os campos", () => {
    expect(corrigirContatoPedidoSchema.parse(valido)).toEqual({ email: "Ana@Exemplo.com", phone: "(34) 99999-1234", motivo: "e-mail digitado errado" });
  });
  it.each([
    ["motivo ausente", { ...valido, motivo: undefined }],
    ["motivo curto", { ...valido, motivo: " ab " }],
    ["e-mail inválido", { ...valido, email: "ana@" }],
    ["telefone curto", { ...valido, phone: "1234567" }],
    ["campo extra", { ...valido, buyerName: "Outra" }],
  ])("recusa %s", (_caso, corpo) => {
    expect(corrigirContatoPedidoSchema.safeParse(corpo).success).toBe(false);
  });
});
