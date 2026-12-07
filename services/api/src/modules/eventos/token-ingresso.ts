import { InternalServerErrorException } from "@nestjs/common";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const PREFIXO_QR = "evento:";

export function obterSegredoQr(): string {
  const secret = process.env.EVENTOS_QR_SECRET;
  if (!secret) throw new InternalServerErrorException({ code: "EVENTOS_QR_SECRET_MISSING", message: "Configuração de ingressos indisponível" });
  return secret;
}

function assinar(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function gerarTokenIngresso(orderNumber: string, itemId: string): { signedToken: string; qrPayload: string } {
  const nonce = randomBytes(18).toString("base64url");
  const payload = `${orderNumber}:${itemId}:${nonce}`;
  const signature = assinar(payload, obterSegredoQr());
  return { signedToken: `${payload}.${signature}`, qrPayload: `${PREFIXO_QR}${payload}.${signature}` };
}

/**
 * Confere o conteúdo lido do QR e devolve o signedToken (sem o prefixo) quando a
 * assinatura confere. Devolve null para qualquer conteúdo que não seja um ingresso válido.
 */
export function lerTokenIngresso(conteudo: string): string | null {
  const texto = conteudo.trim();
  if (!texto.startsWith(PREFIXO_QR)) return null;

  const signedToken = texto.slice(PREFIXO_QR.length);
  const separador = signedToken.lastIndexOf(".");
  if (separador <= 0) return null;

  const payload = signedToken.slice(0, separador);
  const assinaturaRecebida = Buffer.from(signedToken.slice(separador + 1));
  const assinaturaEsperada = Buffer.from(assinar(payload, obterSegredoQr()));
  if (assinaturaRecebida.length !== assinaturaEsperada.length) return null;

  return timingSafeEqual(assinaturaRecebida, assinaturaEsperada) ? signedToken : null;
}
