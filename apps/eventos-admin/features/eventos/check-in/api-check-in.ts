import type { ConfirmarCheckinInput, ConsultarCheckinInput, ReentradaCheckinInput } from "@essencia/shared/schemas";
import type { CartaoCheckin, ContagemCheckin, EntradaCheckinResumo, RespostaEntradaCheckin, SessoesCheckin } from "@essencia/shared/types";
import { buscarApi as buscar } from "../buscar-api";
import { ErroApiMapa } from "../conferencia/api-mapas";

const JSON_HEADERS = { "content-type": "application/json" };
const MENSAGEM_SEM_CONEXAO = "Sem conexão. Tente de novo.";
const MENSAGEM_MUITAS_LEITURAS = "Muitas leituras seguidas. Espere alguns segundos.";

/** Prazo de cada chamada: com a rede travada, a chamada desiste e a tela mostra "Sem conexão". */
export const PRAZO_CHECKIN_MS = 10000;

function sinalComPrazo(): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(PRAZO_CHECKIN_MS);
  // Safari anterior ao 16 não tem AbortSignal.timeout.
  const controle = new AbortController();
  setTimeout(() => controle.abort(new DOMException("Tempo esgotado.", "TimeoutError")), PRAZO_CHECKIN_MS);
  return controle.signal;
}

/**
 * O erro do prazo (TimeoutError) não é TypeError: `buscarApi` o relança e `classificarErroCheckin` o trata como sem conexão.
 * Se o prazo estourar depois dos headers, a leitura do corpo falha e `respostaApi` devolveria `{}` como sucesso;
 * por isso, um sinal abortado sempre vira erro.
 */
export async function buscarComPrazo<T>(url: string, init?: RequestInit): Promise<T> {
  const sinal = sinalComPrazo();
  const resultado = await buscar<T>(url, { ...init, signal: sinal });
  if (sinal.aborted) throw sinal.reason;
  return resultado;
}

function baseCheckin(eventId: string): string {
  return `/eventos-admin/api/eventos/admin/${eventId}/check-in`;
}

function postar<T>(url: string, input: unknown): Promise<T> {
  return buscarComPrazo<T>(url, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(input) });
}

export function listarSessoesCheckin(eventId: string): Promise<SessoesCheckin> {
  return buscarComPrazo(`${baseCheckin(eventId)}/sessoes`);
}

export function consultarIngresso(eventId: string, input: ConsultarCheckinInput): Promise<CartaoCheckin> {
  return postar(`${baseCheckin(eventId)}/consultar`, input);
}

export function confirmarEntrada(eventId: string, input: ConfirmarCheckinInput): Promise<RespostaEntradaCheckin> {
  return postar(`${baseCheckin(eventId)}/confirmar`, input);
}

export function liberarReentrada(eventId: string, input: ReentradaCheckinInput): Promise<RespostaEntradaCheckin> {
  return postar(`${baseCheckin(eventId)}/reentrada`, input);
}

export function desfazerEntrada(eventId: string, checkinId: string): Promise<{ contagem: ContagemCheckin }> {
  return buscarComPrazo(`${baseCheckin(eventId)}/entradas/${encodeURIComponent(checkinId)}/desfazer`, { method: "POST" });
}

export function listarMinhasEntradas(eventId: string, sessaoId: string): Promise<EntradaCheckinResumo[]> {
  return buscarComPrazo(`${baseCheckin(eventId)}/minhas-entradas?sessaoId=${encodeURIComponent(sessaoId)}`);
}

export type ErroCheckin =
  | { tipo: "CONFLITO"; cartao: CartaoCheckin }
  | { tipo: "SESSAO_INDISPONIVEL" }
  | { tipo: "LOGIN" }
  | { tipo: "SEM_ACESSO" }
  | { tipo: "LINK_ENCERRADO" }
  | { tipo: "MENSAGEM"; mensagem: string };

/** Traduz o erro da API (ou da rede) no que a tela do check-in deve fazer. */
export function classificarErroCheckin(erro: unknown): ErroCheckin {
  const semConexao: ErroCheckin = { tipo: "MENSAGEM", mensagem: MENSAGEM_SEM_CONEXAO };
  if (!(erro instanceof ErroApiMapa) || !erro.code || erro.code === "INTERNAL_ERROR") return semConexao;

  switch (erro.code) {
    case "CHECKIN_SITUACAO_MUDOU": {
      const cartao = erro.details?.cartao;
      if (cartao && typeof cartao === "object") return { tipo: "CONFLITO", cartao: cartao as CartaoCheckin };
      return { tipo: "MENSAGEM", mensagem: erro.message };
    }
    case "SESSAO_INDISPONIVEL_CHECKIN":
      return { tipo: "SESSAO_INDISPONIVEL" };
    case "UNAUTHORIZED":
      return { tipo: "LOGIN" };
    case "LINK_PORTARIA_INVALIDO":
    case "LINK_PORTARIA_ENCERRADO":
      return { tipo: "LINK_ENCERRADO" };
    case "TOO_MANY_REQUESTS":
      return { tipo: "MENSAGEM", mensagem: MENSAGEM_MUITAS_LEITURAS };
    case "FORBIDDEN":
      return { tipo: "SEM_ACESSO" };
    default:
      return { tipo: "MENSAGEM", mensagem: erro.message };
  }
}
