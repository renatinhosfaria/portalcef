import type { ConfirmarCheckinInput, ConsultarCheckinInput, ReentradaCheckinInput } from "@essencia/shared/schemas";
import type { CartaoCheckin, ContagemCheckin, EntradaCheckinResumo, RespostaEntradaCheckin, SessoesCheckin } from "@essencia/shared/types";
import { buscarApi as buscar } from "../buscar-api";
import { ErroApiMapa } from "../conferencia/api-mapas";

const JSON_HEADERS = { "content-type": "application/json" };
const MENSAGEM_SEM_CONEXAO = "Sem conexão. Tente de novo.";

function baseCheckin(eventId: string): string {
  return `/eventos-admin/api/eventos/admin/${eventId}/check-in`;
}

function postar<T>(url: string, input: unknown): Promise<T> {
  return buscar<T>(url, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(input) });
}

export function listarSessoesCheckin(eventId: string): Promise<SessoesCheckin> {
  return buscar(`${baseCheckin(eventId)}/sessoes`);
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
  return buscar(`${baseCheckin(eventId)}/entradas/${encodeURIComponent(checkinId)}/desfazer`, { method: "POST" });
}

export function listarMinhasEntradas(eventId: string, sessaoId: string): Promise<EntradaCheckinResumo[]> {
  return buscar(`${baseCheckin(eventId)}/minhas-entradas?sessaoId=${encodeURIComponent(sessaoId)}`);
}

export type ErroCheckin =
  | { tipo: "CONFLITO"; cartao: CartaoCheckin }
  | { tipo: "SESSAO_INDISPONIVEL" }
  | { tipo: "LOGIN" }
  | { tipo: "SEM_ACESSO" }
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
    case "FORBIDDEN":
      return { tipo: "SEM_ACESSO" };
    default:
      return { tipo: "MENSAGEM", mensagem: erro.message };
  }
}
