import { describe, expect, it, vi } from "vitest";
import { visaoVendas } from "./visao-relatorio";
import { exemploVendas } from "./exemplos-relatorio";
import { gerarPdfRelatorio } from "./gerar-pdf-relatorio";

const { pdf } = vi.hoisted(() => ({
  pdf: vi.fn((_elemento: unknown) => ({ toBlob: async () => new Blob(["%PDF-1.4"]) })),
}));
vi.mock("@react-pdf/renderer", () => ({ pdf }));
vi.mock("./documento-relatorio", () => ({ DocumentoRelatorio: () => null }));

describe("gerarPdfRelatorio", () => {
  it("devolve um File PDF com o nome da visão, montado a partir do documento", async () => {
    const visao = visaoVendas(exemploVendas);
    const arquivo = await gerarPdfRelatorio(visao);
    expect(arquivo).toBeInstanceOf(File);
    expect(arquivo.name).toBe(visao.nomeArquivo);
    expect(arquivo.type).toBe("application/pdf");
    const elemento = pdf.mock.calls[0]![0] as { props: { visao: unknown } };
    expect(elemento.props.visao).toBe(visao);
  });
});
