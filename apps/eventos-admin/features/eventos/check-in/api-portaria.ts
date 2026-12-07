import { buscarComPrazo } from "./api-check-in";
import type { ClienteCheckin } from "./cliente-check-in";

/** Vai direto para `/api`, sem o prefixo `/eventos-admin` do painel: o nginx repassa à API com o IP real do celular. */
export const BASE_PORTARIA = "/api/eventos/portaria/check-in";

/** Cliente da portaria: sem cookie de sessão; quem autoriza é o código do link, e o aparelho identifica o celular. */
export function criarClientePortaria(codigo: string, aparelho: string): ClienteCheckin {
  const cabecalhos = { "x-portaria-codigo": codigo, "x-portaria-aparelho": aparelho };

  function pegar<T>(caminho: string): Promise<T> {
    return buscarComPrazo<T>(`${BASE_PORTARIA}/${caminho}`, { credentials: "omit", headers: cabecalhos });
  }

  function postar<T>(caminho: string, input?: unknown): Promise<T> {
    return buscarComPrazo<T>(`${BASE_PORTARIA}/${caminho}`, {
      method: "POST",
      credentials: "omit",
      headers: input === undefined ? cabecalhos : { ...cabecalhos, "content-type": "application/json" },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
  }

  return {
    listarSessoes: () => pegar("sessoes"),
    consultar: (input) => postar("consultar", input),
    confirmar: (input) => postar("confirmar", input),
    reentrada: (input) => postar("reentrada", input),
    desfazer: (checkinId) => postar(`entradas/${encodeURIComponent(checkinId)}/desfazer`),
    ultimasEntradas: (sessaoId) => pegar(`minhas-entradas?sessaoId=${encodeURIComponent(sessaoId)}`),
  };
}
