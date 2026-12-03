import { carregarPdfjs, criarImportarNativo } from "./pdfjs";

describe("carregarPdfjs", () => {
  it("não guarda uma falha: a chamada seguinte tenta importar de novo", async () => {
    const falso = { getDocument: jest.fn() } as any;
    const importar = jest
      .fn()
      .mockRejectedValueOnce(new Error("falha passageira"))
      .mockResolvedValue(falso);

    await expect(carregarPdfjs(importar)).rejects.toThrow("falha passageira");
    await expect(carregarPdfjs(importar)).resolves.toBe(falso);
    expect(importar).toHaveBeenCalledTimes(2);

    // Depois de carregar com sucesso, o resultado fica em cache.
    await expect(carregarPdfjs(importar)).resolves.toBe(falso);
    expect(importar).toHaveBeenCalledTimes(2);
  });
});

describe("criarImportarNativo", () => {
  // O V8 reaproveita a função de `new Function` quando o texto se repete. No Jest, cada arquivo
  // de teste avalia este módulo de novo, no mesmo processo: com texto igual, o import() de um
  // arquivo usava o ambiente de um arquivo anterior, já encerrado ("Test environment has been torn down").
  it("compila um texto próprio a cada chamada", () => {
    expect(criarImportarNativo().toString()).not.toBe(criarImportarNativo().toString());
  });

  it("faz o import() nativo", async () => {
    const importar = criarImportarNativo() as unknown as (especificador: string) => Promise<typeof import("node:path")>;

    await expect(importar("node:path")).resolves.toHaveProperty("join");
  });
});
