import { respostaApi } from "./conferencia/api-mapas";

/** Chamada autenticada à API do painel; devolve `data` ou lança Error com a mensagem da API. */
export async function buscarApi<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: "include", ...init });
  } catch (erro) {
    if (erro instanceof TypeError) throw new Error("Não foi possível falar com o servidor. Tente de novo.");
    throw erro;
  }
  return respostaApi<T>(response, "Não foi possível concluir a operação. Tente de novo.");
}
