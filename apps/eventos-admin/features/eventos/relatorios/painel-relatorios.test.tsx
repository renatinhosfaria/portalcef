// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exemploFinanceiro, exemploVendas } from "./exemplos-relatorio";

const obterRelatorioVendas = vi.hoisted(() => vi.fn());
const obterRelatorioFinanceiro = vi.hoisted(() => vi.fn());

vi.mock("./api-relatorios", () => ({ obterRelatorioVendas, obterRelatorioFinanceiro }));
vi.mock("./visao-relatorio", () => ({
  visaoVendas: () => ({ titulo: "Vendas", evento: "E", geradoEm: "", cartoes: [{ rotulo: "Cartão de vendas", valor: "1" }], avisos: [], blocos: [], nomeArquivo: "v.pdf" }),
  visaoFinanceiro: () => ({ titulo: "Financeiro", evento: "E", geradoEm: "", cartoes: [{ rotulo: "Cartão financeiro", valor: "2" }], avisos: [], blocos: [], nomeArquivo: "f.pdf" }),
}));
vi.mock("./gerar-pdf-relatorio", () => ({ gerarPdfRelatorio: vi.fn() }));
vi.mock("../compartilhar-arquivo", () => ({ compartilharArquivo: vi.fn() }));
vi.mock("@essencia/components/eventos/pdf-ingresso", () => ({ baixarArquivo: vi.fn() }));

import { PainelRelatorios } from "./painel-relatorios";

describe("PainelRelatorios", () => {
  beforeEach(() => {
    obterRelatorioVendas.mockReset().mockResolvedValue(exemploVendas);
    obterRelatorioFinanceiro.mockReset().mockResolvedValue(exemploFinanceiro);
  });
  afterEach(cleanup);

  it("abre em Vendas sem buscar o financeiro", async () => {
    render(<PainelRelatorios eventId="ev-1" />);
    await screen.findByText("Cartão de vendas");
    expect(screen.getByRole("tab", { name: "Vendas" }).getAttribute("aria-selected")).toBe("true");
    expect(obterRelatorioVendas).toHaveBeenCalledWith("ev-1");
    expect(obterRelatorioFinanceiro).not.toHaveBeenCalled();
  });

  it("cada aba busca o próprio relatório uma vez", async () => {
    render(<PainelRelatorios eventId="ev-1" />);
    await screen.findByText("Cartão de vendas");

    fireEvent.click(screen.getByRole("tab", { name: "Financeiro" }));
    await screen.findByText("Cartão financeiro");
    expect(obterRelatorioFinanceiro).toHaveBeenCalledTimes(1);
    expect(obterRelatorioFinanceiro).toHaveBeenCalledWith("ev-1");

    fireEvent.click(screen.getByRole("tab", { name: "Vendas" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Vendas" }).getAttribute("aria-selected")).toBe("true"));
    expect(obterRelatorioVendas).toHaveBeenCalledTimes(1);
    expect(obterRelatorioFinanceiro).toHaveBeenCalledTimes(1);
  });
});
