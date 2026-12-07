// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { LinkPortaria } from "@essencia/shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErroApiMapa } from "../conferencia/api-mapas";
import * as api from "./api-link-portaria";
import { QuadroLinkPortaria } from "./quadro-link-portaria";
import { formatarSessaoCurta } from "./sessoes-check-in";

vi.mock("./api-link-portaria", async () => {
  const real = await vi.importActual<typeof import("./api-link-portaria")>("./api-link-portaria");
  return {
    enderecoLinkPortaria: real.enderecoLinkPortaria,
    obterLinkPortaria: vi.fn(),
    gerarLinkPortaria: vi.fn(),
    desativarLinkPortaria: vi.fn(),
  };
});

const VALIDO_ATE = "2026-12-14T23:00:00Z";
const CRIADO_EM = "2026-12-07T14:00:00Z";

function link(extra: Partial<LinkPortaria> = {}): LinkPortaria {
  return { codigo: "abc123", criadoEm: CRIADO_EM, criadoPorNome: "Renata", validoAte: VALIDO_ATE, vencido: false, ...extra };
}
const endereco = (codigo: string) => `${window.location.origin}/eventos-admin/portaria/${codigo}`;

function montar() {
  const aoFechar = vi.fn();
  render(<QuadroLinkPortaria eventId="e1" aoFechar={aoFechar} />);
  return { aoFechar };
}

function definirNavigator(chave: "clipboard" | "share", valor: unknown) {
  Object.defineProperty(navigator, chave, { value: valor, configurable: true, writable: true });
}

beforeEach(() => {
  vi.mocked(api.obterLinkPortaria).mockReset();
  vi.mocked(api.gerarLinkPortaria).mockReset();
  vi.mocked(api.desativarLinkPortaria).mockReset();
  definirNavigator("share", undefined);
});
afterEach(() => cleanup());

describe("QuadroLinkPortaria", () => {
  it("mostra Carregando… enquanto busca", () => {
    vi.mocked(api.obterLinkPortaria).mockReturnValue(new Promise(() => {}));
    montar();
    expect(screen.getByText("Carregando…")).toBeTruthy();
  });

  it("sem link: mostra aviso e Gerar link gera e mostra o endereço", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: null });
    vi.mocked(api.gerarLinkPortaria).mockResolvedValue({ link: link() });
    montar();
    expect(await screen.findByText("Nenhum link ativo.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Gerar link" }));
    await waitFor(() => expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe(endereco("abc123")));
    expect(api.gerarLinkPortaria).toHaveBeenCalledWith("e1");
  });

  it("link válido mostra endereço, validade e quem gerou", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    montar();
    const campo = (await screen.findByRole("textbox")) as HTMLInputElement;
    expect(campo.value).toBe(endereco("abc123"));
    expect(campo.readOnly).toBe(true);
    expect(screen.getByText(`Vale até ${formatarSessaoCurta(VALIDO_ATE)}`)).toBeTruthy();
    expect(screen.getByText(`Gerado por Renata em ${formatarSessaoCurta(CRIADO_EM)}`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gerar novo link" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desativar link" })).toBeTruthy();
  });

  it("validoAte nulo mostra que vale enquanto o evento tiver sessões", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link({ validoAte: null }) });
    montar();
    expect(await screen.findByText("Vale enquanto o evento tiver sessões")).toBeTruthy();
  });

  it("Copiar link copia o endereço completo e mostra Link copiado", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    definirNavigator("clipboard", { writeText });
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Copiar link" }));
    expect(await screen.findByText("Link copiado")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(endereco("abc123"));
  });

  it("cópia recusada seleciona o endereço e pede para copiar à mão", async () => {
    definirNavigator("clipboard", { writeText: vi.fn().mockRejectedValue(new Error("negado")) });
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    montar();
    const campo = (await screen.findByRole("textbox")) as HTMLInputElement;
    campo.focus();
    campo.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Copiar link" }));
    expect(await screen.findByText("Copie o link selecionado.")).toBeTruthy();
    expect(campo.selectionStart).toBe(0);
    expect(campo.selectionEnd).toBe(endereco("abc123").length);
    expect(screen.queryByText("Link copiado")).toBeNull();
  });

  it("Compartilhar só aparece com navigator.share e compartilha o endereço", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    montar();
    await screen.findByRole("textbox");
    expect(screen.queryByRole("button", { name: "Compartilhar" })).toBeNull();
    cleanup();

    const share = vi.fn().mockResolvedValue(undefined);
    definirNavigator("share", share);
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Compartilhar" }));
    expect(share).toHaveBeenCalledWith({ url: endereco("abc123") });
  });

  it("Compartilhar cancelado (AbortError) não mostra mensagem nenhuma", async () => {
    const erro = new Error("cancelado");
    erro.name = "AbortError";
    const share = vi.fn().mockRejectedValue(erro);
    definirNavigator("share", share);
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Compartilhar" }));
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(screen.queryByText("Copie o link selecionado.")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Compartilhar recusado por outro erro seleciona o endereço e pede para copiar à mão", async () => {
    const erro = new Error("sem gesto");
    erro.name = "NotAllowedError";
    definirNavigator("share", vi.fn().mockRejectedValue(erro));
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    montar();
    const campo = (await screen.findByRole("textbox")) as HTMLInputElement;
    campo.focus();
    campo.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Compartilhar" }));
    expect(await screen.findByText("Copie o link selecionado.")).toBeTruthy();
    expect(campo.selectionStart).toBe(0);
    expect(campo.selectionEnd).toBe(endereco("abc123").length);
  });

  it("Gerar novo link pede confirmação; Não não chama a API, Sim gera", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    vi.mocked(api.gerarLinkPortaria).mockResolvedValue({ link: link({ codigo: "novo99" }) });
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Gerar novo link" }));
    expect(screen.getByText("Quem estiver usando o link atual vai parar de conseguir fazer check-in. Gerar novo link?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Não" }));
    expect(api.gerarLinkPortaria).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Gerar novo link" }));
    fireEvent.click(screen.getByRole("button", { name: "Sim, gerar novo" }));
    await waitFor(() => expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe(endereco("novo99")));
    expect(api.gerarLinkPortaria).toHaveBeenCalledWith("e1");
  });

  it("Desativar link pede confirmação e volta a Nenhum link ativo.", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    vi.mocked(api.desativarLinkPortaria).mockResolvedValue({ link: null });
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Desativar link" }));
    expect(screen.getByText("Quem estiver usando o link vai parar de conseguir fazer check-in. Desativar?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sim, desativar" }));
    expect(await screen.findByText("Nenhum link ativo.")).toBeTruthy();
    expect(api.desativarLinkPortaria).toHaveBeenCalledWith("e1");
  });

  it("link vencido mostra quando venceu e as ações", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link({ vencido: true }) });
    montar();
    expect(await screen.findByText(`Este link venceu em ${formatarSessaoCurta(VALIDO_ATE)}`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gerar novo link" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desativar link" })).toBeTruthy();
  });

  it("erro ao carregar mostra a mensagem e Tentar de novo busca outra vez", async () => {
    vi.mocked(api.obterLinkPortaria).mockRejectedValueOnce(new Error("falhou")).mockResolvedValueOnce({ link: null });
    montar();
    expect(await screen.findByText("Não foi possível carregar o link. Tente de novo.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Nenhum link ativo.")).toBeTruthy();
    expect(api.obterLinkPortaria).toHaveBeenCalledTimes(2);
  });

  it("erro ao gerar ou desativar mostra a mensagem e mantém o link na tela", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
    vi.mocked(api.gerarLinkPortaria).mockRejectedValue(new ErroApiMapa("Evento encerrado."));
    vi.mocked(api.desativarLinkPortaria).mockRejectedValue(new ErroApiMapa("Sem permissão."));
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Gerar novo link" }));
    fireEvent.click(screen.getByRole("button", { name: "Sim, gerar novo" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Evento encerrado.");
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe(endereco("abc123"));

    fireEvent.click(screen.getByRole("button", { name: "Desativar link" }));
    fireEvent.click(screen.getByRole("button", { name: "Sim, desativar" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Sem permissão."));
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe(endereco("abc123"));
  });

  it("Fechar chama aoFechar", async () => {
    vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: null });
    const { aoFechar } = montar();
    await screen.findByText("Nenhum link ativo.");
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(aoFechar).toHaveBeenCalledOnce();
  });

  describe("sessão vencida (UNAUTHORIZED)", () => {
    function erroSessao(): ErroApiMapa {
      const erro = new ErroApiMapa("Sessão expirada");
      erro.code = "UNAUTHORIZED";
      return erro;
    }
    const reload = vi.fn();
    beforeEach(() => {
      reload.mockReset();
      vi.stubGlobal("location", { ...window.location, reload });
    });
    afterEach(() => vi.unstubAllGlobals());

    it("falha ao obter recarrega a página", async () => {
      vi.mocked(api.obterLinkPortaria).mockRejectedValue(erroSessao());
      montar();
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    });

    it("falha ao gerar recarrega a página", async () => {
      vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: null });
      vi.mocked(api.gerarLinkPortaria).mockRejectedValue(erroSessao());
      montar();
      fireEvent.click(await screen.findByRole("button", { name: "Gerar link" }));
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    });

    it("falha ao desativar recarrega a página", async () => {
      vi.mocked(api.obterLinkPortaria).mockResolvedValue({ link: link() });
      vi.mocked(api.desativarLinkPortaria).mockRejectedValue(erroSessao());
      montar();
      fireEvent.click(await screen.findByRole("button", { name: "Desativar link" }));
      fireEvent.click(screen.getByRole("button", { name: "Sim, desativar" }));
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    });
  });
});
