import { afterEach, describe, expect, it, vi } from "vitest";
import { BASE_PORTARIA, criarClientePortaria } from "./api-portaria";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fingirFetch(data: unknown = {}) {
  const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data })));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function cabecalhos(init?: RequestInit): Record<string, string> {
  return init?.headers as Record<string, string>;
}

const cliente = () => criarClientePortaria("cod-1", "aparelho-1");

describe("criarClientePortaria", () => {
  it("usa a base da portaria sem o prefixo do painel", () => {
    expect(BASE_PORTARIA).toBe("/api/eventos/portaria/check-in");
  });

  it("listarSessoes: GET sessoes com os dois cabeçalhos", async () => {
    const f = fingirFetch({ sessoes: [] });
    await cliente().listarSessoes();
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`${BASE_PORTARIA}/sessoes`);
    expect(init?.method ?? "GET").toBe("GET");
    expect(cabecalhos(init)).toMatchObject({ "x-portaria-codigo": "cod-1", "x-portaria-aparelho": "aparelho-1" });
    expect(init?.credentials).toBe("omit");
  });

  it.each([
    ["consultar", "consultar"],
    ["confirmar", "confirmar"],
    ["reentrada", "reentrada"],
  ] as const)("%s: POST %s com corpo JSON e cabeçalhos", async (metodo, caminho) => {
    const f = fingirFetch();
    const input = { ingressoId: "i1" } as never;
    await cliente()[metodo](input);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`${BASE_PORTARIA}/${caminho}`);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify(input));
    expect(cabecalhos(init)).toMatchObject({
      "content-type": "application/json",
      "x-portaria-codigo": "cod-1",
      "x-portaria-aparelho": "aparelho-1",
    });
    expect(init?.credentials).toBe("omit");
  });

  it("desfazer: POST entradas/<id>/desfazer com o id codificado", async () => {
    const f = fingirFetch({ contagem: {} });
    await cliente().desfazer("c1");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`${BASE_PORTARIA}/entradas/c1/desfazer`);
    expect(init?.method).toBe("POST");
    expect(cabecalhos(init)).toMatchObject({ "x-portaria-codigo": "cod-1", "x-portaria-aparelho": "aparelho-1" });
    expect(init?.credentials).toBe("omit");

    await cliente().desfazer("a/b");
    expect(f.mock.calls[1]![0]).toBe(`${BASE_PORTARIA}/entradas/a%2Fb/desfazer`);
  });

  it("ultimasEntradas: GET minhas-entradas?sessaoId=", async () => {
    const f = fingirFetch([]);
    await cliente().ultimasEntradas("s1");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`${BASE_PORTARIA}/minhas-entradas?sessaoId=s1`);
    expect(cabecalhos(init)).toMatchObject({ "x-portaria-codigo": "cod-1", "x-portaria-aparelho": "aparelho-1" });
    expect(init?.credentials).toBe("omit");
  });
});
