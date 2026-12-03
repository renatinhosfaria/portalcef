import type { CorrigirContatoPedidoInput } from "@essencia/shared/schemas";
import type { PedidoAdminResumo, PedidoComIngressos } from "@essencia/shared/types";
import { respostaApi } from "../conferencia/api-mapas";

const JSON_HEADERS = { "content-type": "application/json" };

function baseEvento(eventId: string): string {
  return `/eventos-admin/api/eventos/admin/${eventId}`;
}

async function buscar<T>(url: string, init?: RequestInit): Promise<T> {
  return respostaApi<T>(await fetch(url, { credentials: "include", ...init }));
}

export function listarPedidos(eventId: string): Promise<PedidoAdminResumo[]> {
  return buscar(`${baseEvento(eventId)}/pedidos`);
}

export function obterVoucherPedido(eventId: string, orderId: string): Promise<PedidoComIngressos> {
  return buscar(`${baseEvento(eventId)}/pedidos/${encodeURIComponent(orderId)}/voucher`);
}

export function corrigirContatoPedido(eventId: string, orderId: string, input: CorrigirContatoPedidoInput): Promise<PedidoAdminResumo> {
  return buscar(`${baseEvento(eventId)}/pedidos/${encodeURIComponent(orderId)}/contato`, {
    method: "PATCH",
    headers: JSON_HEADERS,
    body: JSON.stringify(input),
  });
}
