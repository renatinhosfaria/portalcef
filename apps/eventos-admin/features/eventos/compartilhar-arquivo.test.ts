// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { baixarArquivo, compartilharOuBaixar } from "@essencia/components/eventos/pdf-ingresso";
import { compartilharArquivo } from "./compartilhar-arquivo";

vi.mock("@essencia/components/eventos/pdf-ingresso", () => ({
  compartilharOuBaixar: vi.fn(),
  baixarArquivo: vi.fn(),
}));

const arquivo = new File(["pdf"], "teste.pdf", { type: "application/pdf" });

beforeEach(() => vi.clearAllMocks());

describe("compartilharArquivo", () => {
  it("devolve compartilhado quando o navegador compartilha", async () => {
    vi.mocked(compartilharOuBaixar).mockResolvedValue("compartilhado");
    await expect(compartilharArquivo(arquivo)).resolves.toBe("compartilhado");
    expect(baixarArquivo).not.toHaveBeenCalled();
  });

  it("devolve cancelado quando a pessoa fecha a folha de compartilhamento", async () => {
    vi.mocked(compartilharOuBaixar).mockRejectedValue(new DOMException("cancelado", "AbortError"));
    await expect(compartilharArquivo(arquivo)).resolves.toBe("cancelado");
    expect(baixarArquivo).not.toHaveBeenCalled();
  });

  it("baixa o arquivo quando o navegador nega o compartilhamento (DOMException)", async () => {
    vi.mocked(compartilharOuBaixar).mockRejectedValue(new DOMException("negado", "NotAllowedError"));
    await expect(compartilharArquivo(arquivo)).resolves.toBe("baixado");
    expect(baixarArquivo).toHaveBeenCalledWith(arquivo);
  });

  it("baixa o arquivo quando o erro é um Error com name NotAllowedError", async () => {
    vi.mocked(compartilharOuBaixar).mockRejectedValue(Object.assign(new Error("negado"), { name: "NotAllowedError" }));
    await expect(compartilharArquivo(arquivo)).resolves.toBe("baixado");
    expect(baixarArquivo).toHaveBeenCalledWith(arquivo);
  });

  it("repassa qualquer outro erro", async () => {
    const erro = new Error("falhou");
    vi.mocked(compartilharOuBaixar).mockRejectedValue(erro);
    await expect(compartilharArquivo(arquivo)).rejects.toBe(erro);
  });
});
