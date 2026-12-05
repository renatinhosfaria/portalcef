import { InternalServerErrorException } from "@nestjs/common";
import { gerarTokenIngresso, lerTokenIngresso } from "./token-ingresso";

describe("gerarTokenIngresso", () => {
  const segredoOriginal = process.env.EVENTOS_QR_SECRET;

  afterEach(() => {
    if (segredoOriginal === undefined) delete process.env.EVENTOS_QR_SECRET;
    else process.env.EVENTOS_QR_SECRET = segredoOriginal;
  });

  it("assina o token e monta o qrPayload com o prefixo evento:", () => {
    process.env.EVENTOS_QR_SECRET = "segredo-de-teste";

    const { signedToken, qrPayload } = gerarTokenIngresso("PED1", "item-1");

    expect(qrPayload).toBe(`evento:${signedToken}`);
    expect(signedToken.startsWith("PED1:item-1:")).toBe(true);
    expect(signedToken.split(".")).toHaveLength(2);
  });

  it("gera tokens diferentes a cada chamada", () => {
    process.env.EVENTOS_QR_SECRET = "segredo-de-teste";

    expect(gerarTokenIngresso("PED1", "item-1").signedToken).not.toBe(gerarTokenIngresso("PED1", "item-1").signedToken);
  });

  it("falha sem EVENTOS_QR_SECRET", () => {
    delete process.env.EVENTOS_QR_SECRET;

    expect(() => gerarTokenIngresso("PED1", "item-1")).toThrow(InternalServerErrorException);
    try {
      gerarTokenIngresso("PED1", "item-1");
    } catch (erro: any) {
      expect(erro.getResponse()).toMatchObject({ code: "EVENTOS_QR_SECRET_MISSING" });
    }
  });
});

describe("lerTokenIngresso", () => {
  const segredoOriginal = process.env.EVENTOS_QR_SECRET;

  beforeEach(() => {
    process.env.EVENTOS_QR_SECRET = "segredo-de-teste";
  });

  afterEach(() => {
    if (segredoOriginal === undefined) delete process.env.EVENTOS_QR_SECRET;
    else process.env.EVENTOS_QR_SECRET = segredoOriginal;
  });

  function trocarUltimoCaractere(texto: string): string {
    const ultimo = texto.slice(-1);
    return texto.slice(0, -1) + (ultimo === "A" ? "B" : "A");
  }

  it("devolve o signedToken quando a assinatura confere", () => {
    const { signedToken, qrPayload } = gerarTokenIngresso("ORD-1", "item-1");

    expect(lerTokenIngresso(qrPayload)).toBe(signedToken);
  });

  it("ignora espaços e quebras de linha nas pontas", () => {
    const { signedToken, qrPayload } = gerarTokenIngresso("ORD-1", "item-1");

    expect(lerTokenIngresso(`  \n${qrPayload}  \n`)).toBe(signedToken);
  });

  it("devolve null quando a assinatura foi alterada", () => {
    const { qrPayload } = gerarTokenIngresso("ORD-1", "item-1");

    expect(lerTokenIngresso(trocarUltimoCaractere(qrPayload))).toBeNull();
  });

  it("devolve null quando o payload foi alterado", () => {
    const { qrPayload } = gerarTokenIngresso("ORD-1", "item-1");

    expect(lerTokenIngresso(qrPayload.replace("ORD-1", "ORD-2"))).toBeNull();
  });

  it("devolve null sem o prefixo evento:", () => {
    const { signedToken } = gerarTokenIngresso("ORD-1", "item-1");

    expect(lerTokenIngresso(signedToken)).toBeNull();
  });

  it.each(["evento:", "", "https://exemplo.com", "evento:sem-ponto"])("devolve null para conteúdo inválido %p", (conteudo) => {
    expect(lerTokenIngresso(conteudo)).toBeNull();
  });

  it("falha sem EVENTOS_QR_SECRET", () => {
    const { qrPayload } = gerarTokenIngresso("ORD-1", "item-1");
    delete process.env.EVENTOS_QR_SECRET;

    expect(() => lerTokenIngresso(qrPayload)).toThrow(InternalServerErrorException);
    try {
      lerTokenIngresso(qrPayload);
    } catch (erro: any) {
      expect(erro.getResponse()).toMatchObject({ code: "EVENTOS_QR_SECRET_MISSING" });
    }
  });
});
