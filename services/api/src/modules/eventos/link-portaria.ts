import { createHmac, timingSafeEqual } from "node:crypto";
import { obterSegredoQr } from "./token-ingresso";

const ROTULO_CHAVE_LINK = "eventos:link-portaria";
const TAMANHO_MAXIMO_CODIGO = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function chaveLinkPortaria(): Buffer {
  return createHmac("sha256", obterSegredoQr()).update(ROTULO_CHAVE_LINK).digest();
}

function assinarLinkId(linkId: string): string {
  return createHmac("sha256", chaveLinkPortaria()).update(linkId).digest("base64url");
}

/** Monta o código que a portaria digita ou lê do link: `${linkId}.${assinatura}`. */
export function gerarCodigoPortaria(linkId: string): string {
  return `${linkId}.${assinarLinkId(linkId)}`;
}

/**
 * Confere o código enviado pela portaria e devolve o linkId quando a assinatura confere.
 * Devolve null para entrada inválida (inclusive texto com mais de 200 caracteres brutos),
 * sem lançar erro por isso. A ausência de EVENTOS_QR_SECRET continua lançando.
 */
export function lerCodigoPortaria(codigo: string): string | null {
  if (codigo.length > TAMANHO_MAXIMO_CODIGO) return null;

  const texto = codigo.trim();
  const separador = texto.lastIndexOf(".");
  if (separador <= 0) return null;

  const linkId = texto.slice(0, separador);
  if (!UUID.test(linkId)) return null;

  const assinaturaRecebida = Buffer.from(texto.slice(separador + 1));
  const assinaturaEsperada = Buffer.from(assinarLinkId(linkId));
  if (assinaturaRecebida.length !== assinaturaEsperada.length) return null;

  return timingSafeEqual(assinaturaRecebida, assinaturaEsperada) ? linkId : null;
}
