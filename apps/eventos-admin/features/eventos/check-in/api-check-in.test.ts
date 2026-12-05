import { afterEach, describe, expect, it, vi } from "vitest";
import type { CartaoCheckin } from "@essencia/shared/types";
import { ErroApiMapa } from "../conferencia/api-mapas";
import {
  classificarErroCheckin,
  confirmarEntrada,
  consultarIngresso,
  desfazerEntrada,
  liberarReentrada,
  listarMinhasEntradas,
  listarSessoesCheckin,
} from "./api-check-in";

const BASE = "/eventos-admin/api/eventos/admin/ev-1/check-in";

afterEach(() => vi.unstubAllGlobals());

function fingirFetch(data: unknown) {
  const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data })));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function erroApi(message: string, code?: string, details?: Record<string, unknown>): ErroApiMapa {
  const erro = new ErroApiMapa(message);
  erro.code = code;
  erro.details = details;
  return erro;
}

describe("api-check-in", () => {
  it("lista as sessões com GET", async () => {
    const dados = { evento: { id: "ev-1", nome: "Festa" }, sessoes: [] };
    const fetchMock = fingirFetch(dados);

    await expect(listarSessoesCheckin("ev-1")).resolves.toEqual(dados);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/sessoes`);
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBeUndefined();
  });

  it.each([
    ["consultarIngresso", "consultar", consultarIngresso],
    ["confirmarEntrada", "confirmar", confirmarEntrada],
  ] as const)("%s envia POST com corpo JSON", async (_nome, caminho, funcao) => {
    const fetchMock = fingirFetch({ ok: true });
    const input = { sessaoId: "s-1", codigo: "abc" };

    await funcao("ev-1", input as never);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`${BASE}/${caminho}`);
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("include");
    expect(init?.body).toBe(JSON.stringify(input));
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });

  it("libera a reentrada com POST e corpo JSON", async () => {
    const fetchMock = fingirFetch({ checkinId: "c-1" });
    const input = { sessaoId: "s-1", codigo: "abc", motivo: "Saiu para o carro" };

    await liberarReentrada("ev-1", input as never);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`${BASE}/reentrada`);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify(input));
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });

  it("desfaz a entrada com POST e id codificado", async () => {
    const fetchMock = fingirFetch({ contagem: { entraram: 1, total: 2 } });

    await expect(desfazerEntrada("ev-1", "c/1")).resolves.toEqual({ contagem: { entraram: 1, total: 2 } });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(`${BASE}/entradas/c%2F1/desfazer`);
    expect(init?.method).toBe("POST");
  });

  it("lista as minhas entradas com a sessão codificada na consulta", async () => {
    const fetchMock = fingirFetch([]);

    await expect(listarMinhasEntradas("ev-1", "s 1&x")).resolves.toEqual([]);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/minhas-entradas?sessaoId=s%201%26x`);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBeUndefined();
  });
});

describe("classificarErroCheckin", () => {
  const cartao = { situacao: "JA_ENTROU" } as unknown as CartaoCheckin;

  it("conflito com o cartão atual", () => {
    expect(classificarErroCheckin(erroApi("mudou", "CHECKIN_SITUACAO_MUDOU", { cartao }))).toEqual({ tipo: "CONFLITO", cartao });
  });

  it("conflito sem cartão cai na mensagem da API", () => {
    expect(classificarErroCheckin(erroApi("mudou", "CHECKIN_SITUACAO_MUDOU"))).toEqual({ tipo: "MENSAGEM", mensagem: "mudou" });
  });

  it("sessão indisponível", () => {
    expect(classificarErroCheckin(erroApi("x", "SESSAO_INDISPONIVEL_CHECKIN"))).toEqual({ tipo: "SESSAO_INDISPONIVEL" });
  });

  it("não autenticado pede login", () => {
    expect(classificarErroCheckin(erroApi("x", "UNAUTHORIZED"))).toEqual({ tipo: "LOGIN" });
  });

  it("proibido vira sem acesso", () => {
    expect(classificarErroCheckin(erroApi("x", "FORBIDDEN"))).toEqual({ tipo: "SEM_ACESSO" });
  });

  it.each([
    ["erro de rede do buscarApi", new Error("Não foi possível falar com o servidor. Tente de novo.")],
    ["erro sem code", erroApi("qualquer")],
    ["INTERNAL_ERROR", erroApi("falha", "INTERNAL_ERROR")],
    ["valor desconhecido", "texto"],
  ])("%s vira sem conexão", (_nome, erro) => {
    expect(classificarErroCheckin(erro)).toEqual({ tipo: "MENSAGEM", mensagem: "Sem conexão. Tente de novo." });
  });

  it("outros códigos usam a mensagem da API", () => {
    expect(classificarErroCheckin(erroApi("Ingresso não encontrado", "NOT_FOUND"))).toEqual({ tipo: "MENSAGEM", mensagem: "Ingresso não encontrado" });
  });
});
