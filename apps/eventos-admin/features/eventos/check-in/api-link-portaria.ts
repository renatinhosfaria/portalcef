import type { RespostaLinkPortaria } from "@essencia/shared/types";
import { buscarApi } from "../buscar-api";

function baseLink(eventId: string): string {
  return `/eventos-admin/api/eventos/admin/${eventId}/check-in/link`;
}

export function obterLinkPortaria(eventId: string): Promise<RespostaLinkPortaria> {
  return buscarApi<RespostaLinkPortaria>(baseLink(eventId));
}

export function gerarLinkPortaria(eventId: string): Promise<RespostaLinkPortaria> {
  return buscarApi<RespostaLinkPortaria>(baseLink(eventId), { method: "POST" });
}

export function desativarLinkPortaria(eventId: string): Promise<RespostaLinkPortaria> {
  return buscarApi<RespostaLinkPortaria>(`${baseLink(eventId)}/desativar`, { method: "POST" });
}

export function enderecoLinkPortaria(codigo: string, origem: string): string {
  return `${origem}/eventos-admin/portaria/${codigo}`;
}
