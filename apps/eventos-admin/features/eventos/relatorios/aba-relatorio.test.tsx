// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exemploFinanceiro } from "./exemplos-relatorio";
import { visaoFinanceiro, type VisaoRelatorio } from "./visao-relatorio";

const gerarPdfRelatorio = vi.hoisted(() => vi.fn());
const compartilharArquivo = vi.hoisted(() => vi.fn());
const baixarArquivo = vi.hoisted(() => vi.fn());

vi.mock("./gerar-pdf-relatorio", () => ({ gerarPdfRelatorio }));
vi.mock("../compartilhar-arquivo", () => ({ compartilharArquivo }));
vi.mock("@essencia/components/eventos/pdf-ingresso", () => ({ baixarArquivo }));

import { AbaRelatorio } from "./aba-relatorio";

const visao: VisaoRelatorio = visaoFinanceiro(exemploFinanceiro);
const arquivo = new File(["pdf"], "relatorio.pdf", { type: "application/pdf" });

describe("AbaRelatorio", () => {
  beforeEach(() => {
    gerarPdfRelatorio.mockReset();
    compartilharArquivo.mockReset();
    baixarArquivo.mockReset();
  });
  afterEach(cleanup);

  it("mostra o carregamento e depois cartões, avisos e tabelas", async () => {
    render(<AbaRelatorio carregar={() => Promise.resolve(visao)} />);
    expect(screen.getByText("Carregando relatório…")).toBeTruthy();

    await screen.findByRole("table", { name: visao.blocos[0]!.titulo });
    for (const cartao of visao.cartoes) expect(screen.getAllByText(cartao.rotulo).length).toBeGreaterThan(0);
    for (const bloco of visao.blocos) {
      const tabela = screen.getByRole("table", { name: bloco.titulo });
      expect(tabela.querySelector("caption")?.textContent).toBe(bloco.titulo);
    }
    const avisos = screen.getByRole("list", { name: "Avisos" });
    expect(within(avisos).getAllByRole("listitem")).toHaveLength(visao.avisos.length);
    expect(screen.getByText("provisório")).toBeTruthy();
  });

  it("erro ao carregar mostra a mensagem e Tentar de novo recarrega", async () => {
    const carregar = vi.fn().mockRejectedValueOnce(new Error("Acesso negado")).mockResolvedValueOnce(visao);
    render(<AbaRelatorio carregar={carregar} />);

    await screen.findByText("Não foi possível carregar o relatório.");
    expect(screen.getByText("Acesso negado")).toBeTruthy();
    expect(document.body.textContent).not.toContain("R$ 0,00");

    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await screen.findByRole("table", { name: visao.blocos[0]!.titulo });
    expect(carregar).toHaveBeenCalledTimes(2);
  });

  it("Baixar PDF gera o arquivo uma vez mesmo com cliques repetidos", async () => {
    let resolver!: (f: File) => void;
    gerarPdfRelatorio.mockReturnValue(new Promise<File>((r) => { resolver = r; }));
    render(<AbaRelatorio carregar={() => Promise.resolve(visao)} />);
    const botao = await screen.findByRole("button", { name: "Baixar PDF" });

    fireEvent.click(botao);
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(gerarPdfRelatorio).toHaveBeenCalledTimes(1);
    expect(gerarPdfRelatorio).toHaveBeenCalledWith(visao);
    expect(screen.getByRole("button", { name: "Gerando…" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Compartilhar" }) as HTMLButtonElement).disabled).toBe(true);

    resolver(arquivo);
    await waitFor(() => expect(baixarArquivo).toHaveBeenCalledWith(arquivo));
    await screen.findByRole("button", { name: "Baixar PDF" });
  });

  it("Compartilhar avisa quando caiu no download", async () => {
    gerarPdfRelatorio.mockResolvedValue(arquivo);
    compartilharArquivo.mockResolvedValue("baixado");
    render(<AbaRelatorio carregar={() => Promise.resolve(visao)} />);

    fireEvent.click(await screen.findByRole("button", { name: "Compartilhar" }));
    await screen.findByText("O PDF foi baixado. Anexe o arquivo na conversa do WhatsApp.");
    expect(compartilharArquivo).toHaveBeenCalledWith(arquivo);
  });

  it("Compartilhar cancelado não mostra nada", async () => {
    gerarPdfRelatorio.mockResolvedValue(arquivo);
    compartilharArquivo.mockResolvedValue("cancelado");
    render(<AbaRelatorio carregar={() => Promise.resolve(visao)} />);

    fireEvent.click(await screen.findByRole("button", { name: "Compartilhar" }));
    await waitFor(() => expect(compartilharArquivo).toHaveBeenCalled());
    await screen.findByRole("button", { name: "Compartilhar" });
    expect(screen.queryByText(/O PDF foi baixado/)).toBeNull();
    expect(screen.queryByText(/Não foi possível gerar o PDF/)).toBeNull();
  });

  it("falha no PDF mostra o erro e mantém as tabelas", async () => {
    gerarPdfRelatorio.mockRejectedValue(new Error("falhou"));
    render(<AbaRelatorio carregar={() => Promise.resolve(visao)} />);

    fireEvent.click(await screen.findByRole("button", { name: "Baixar PDF" }));
    await screen.findByText("Não foi possível gerar o PDF. Tente de novo.");
    expect(screen.getByRole("table", { name: visao.blocos[0]!.titulo })).toBeTruthy();
  });
});
