import { createHmac } from "node:crypto";
import { gerarCodigoPortaria, lerCodigoPortaria } from "./link-portaria";

const ID = "3f2b8c1e-5a4d-4b7e-9c2f-1a2b3c4d5e6f";
const OUTRO_ID = "9a8b7c6d-1e2f-4a3b-8c9d-0e1f2a3b4c5d";

function trocarUltimoCaractere(texto: string): string {
  const ultimo = texto.slice(-1);
  return texto.slice(0, -1) + (ultimo === "A" ? "B" : "A");
}

describe("código assinado do link da portaria", () => {
  const segredoOriginal = process.env.EVENTOS_QR_SECRET;

  beforeAll(() => {
    process.env.EVENTOS_QR_SECRET = "segredo-de-teste";
  });

  afterAll(() => {
    if (segredoOriginal === undefined) delete process.env.EVENTOS_QR_SECRET;
    else process.env.EVENTOS_QR_SECRET = segredoOriginal;
  });

  it("devolve o linkId para um código gerado", () => {
    expect(lerCodigoPortaria(gerarCodigoPortaria(ID))).toBe(ID);
  });

  it("ignora espaços e quebras de linha nas pontas", () => {
    expect(lerCodigoPortaria(`  \n${gerarCodigoPortaria(ID)}  \n`)).toBe(ID);
  });

  it("devolve null quando a assinatura tem um caractere trocado", () => {
    expect(lerCodigoPortaria(trocarUltimoCaractere(gerarCodigoPortaria(ID)))).toBeNull();
  });

  it("devolve null quando o linkId é de outro UUID", () => {
    const assinaturaDoPrimeiro = gerarCodigoPortaria(ID).split(".")[1];

    expect(lerCodigoPortaria(`${OUTRO_ID}.${assinaturaDoPrimeiro}`)).toBeNull();
  });

  it("devolve null quando o código perde o último caractere", () => {
    const codigo = gerarCodigoPortaria(ID);

    expect(lerCodigoPortaria(codigo.slice(0, -1))).toBeNull();
  });

  it.each(["um texto sem ponto", "abc.def", ""])("devolve null para conteúdo inválido %p", (conteudo) => {
    expect(lerCodigoPortaria(conteudo)).toBeNull();
  });

  it("devolve null para texto enorme sem ponto", () => {
    expect(lerCodigoPortaria("x".repeat(5000))).toBeNull();
  });

  it("devolve null quando o texto bruto passa de 200 caracteres, mesmo que o código sem espaços seja válido", () => {
    // Sem a guarda de tamanho, o trim tornaria este código válido e a função devolveria ID.
    const entrada = " ".repeat(200) + gerarCodigoPortaria(ID);

    expect(lerCodigoPortaria(entrada)).toBeNull();
  });

  it("devolve null quando a assinatura usa a chave do QR direto, sem o rótulo do link", () => {
    const assinaturaDeQr = createHmac("sha256", "segredo-de-teste").update(ID).digest("base64url");

    expect(lerCodigoPortaria(`${ID}.${assinaturaDeQr}`)).toBeNull();
  });
});
