// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import type { CartaoCheckin, EntradaCheckinResumo, RespostaEntradaCheckin, SessaoCheckin } from "@essencia/shared/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErroApiMapa } from "../conferencia/api-mapas";
import * as api from "./api-check-in";
import { desbloquearAudio, tocarBipe } from "./bipe";
import { criarClientePainel, type ClienteCheckin } from "./cliente-check-in";
import { TelaCheckIn } from "./tela-check-in";

vi.mock("./api-check-in", async () => {
  const real = await vi.importActual<typeof import("./api-check-in")>("./api-check-in");
  return {
    classificarErroCheckin: real.classificarErroCheckin,
    listarSessoesCheckin: vi.fn(),
    consultarIngresso: vi.fn(),
    confirmarEntrada: vi.fn(),
    liberarReentrada: vi.fn(),
    desfazerEntrada: vi.fn(),
    listarMinhasEntradas: vi.fn(),
  };
});
vi.mock("./quadro-link-portaria", () => ({
  QuadroLinkPortaria: ({ aoFechar }: { aoFechar: () => void }) => (
    <div>
      quadro do link
      <button type="button" onClick={aoFechar}>
        fechar quadro
      </button>
    </div>
  ),
}));
vi.mock("./bipe", () => ({ tocarBipe: vi.fn(), desbloquearAudio: vi.fn() }));
vi.mock("./leitor-qr", () => ({
  LeitorQr: ({ pausado, aoLer }: { pausado: boolean; aoLer: (codigo: string) => void }) => (
    <div data-testid="leitor" data-pausado={String(pausado)}>
      <button type="button" onClick={() => aoLer(document.getElementById("codigo-falso")!.dataset.codigo!)}>
        simular leitura
      </button>
    </div>
  ),
}));
// O elemento que carrega o código lido pelo leitor falso.
function definirCodigo(codigo: string) {
  let el = document.getElementById("codigo-falso");
  if (!el) {
    el = document.createElement("div");
    el.id = "codigo-falso";
    document.body.appendChild(el);
  }
  el.dataset.codigo = codigo;
}

const sessao = (id: string, startsAt: string, endsAt: string, entraram = 1, total = 3): SessaoCheckin => ({
  id,
  startsAt,
  endsAt,
  status: "PUBLICADA",
  entraram,
  total,
});

const ingresso = {
  id: "i1",
  numero: "K7Q482MX",
  participantName: "Maria Souza",
  studentName: "Ana Souza",
  rowLabel: "B",
  seatNumber: "12",
  ticketTypeName: "Inteira",
  orderNumber: "PED-0042",
};
const cartaoValido: CartaoCheckin = { situacao: "VALIDO", ingresso };
// Outra pessoa, lida depois: o cartão dela não pode receber o resultado do anterior.
const cartaoB: CartaoCheckin = {
  situacao: "VALIDO",
  ingresso: { ...ingresso, id: "i2", numero: "P3R9T2WZ", participantName: "Carla Dias", seatNumber: "13" },
};
const respostaA: RespostaEntradaCheckin = { checkinId: "c1", cartao: cartaoValido, contagem: { entraram: 2, total: 3 } };
const entrada: EntradaCheckinResumo = {
  id: "c1",
  tipo: "VALIDO",
  em: "2026-12-06T22:12:00Z",
  numero: "K7Q482MX",
  participantName: "Beatriz Souza",
  rowLabel: "B",
  seatNumber: "12",
};

const UMA_SESSAO = [sessao("s1", "2026-12-06T22:00:00Z", "2026-12-07T01:00:00Z")];
const mocks = vi.mocked(api);
const clientePainel = criarClientePainel("e1");

async function montar(sessoes: SessaoCheckin[] = UMA_SESSAO) {
  mocks.listarSessoesCheckin.mockResolvedValue({ evento: { id: "e1", nome: "Festa" }, sessoes });
  render(<TelaCheckIn modo="PAINEL" cliente={clientePainel} eventId="e1" />);
  await act(async () => {});
}

async function lerQr(codigo: string) {
  definirCodigo(codigo);
  fireEvent.click(screen.getByRole("button", { name: "simular leitura" }));
  await act(async () => {});
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listarMinhasEntradas.mockResolvedValue([]);
  mocks.consultarIngresso.mockResolvedValue(cartaoValido);
});

afterEach(() => {
  cleanup();
  document.getElementById("codigo-falso")?.remove();
  vi.useRealTimers();
});

describe("TelaCheckIn", () => {
  it("com uma sessão abre direto nela", async () => {
    await montar();
    expect(screen.getByText(/Entraram 1 de 3/)).toBeTruthy();
    expect(mocks.listarMinhasEntradas).toHaveBeenCalledWith("e1", "s1");
  });

  it("sem sessões mostra o aviso e o Sair", async () => {
    await montar([]);
    expect(screen.getByText("Nenhuma sessão disponível para check-in.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sair" }).getAttribute("href")).toContain("/eventos/e1");
  });

  it("com duas sessões em outro dia mostra o seletor e a escolha abre o topo da sessão", async () => {
    await montar([
      sessao("s1", "2030-01-05T22:00:00Z", "2030-01-06T01:00:00Z", 0, 10),
      sessao("s2", "2030-01-06T19:00:00Z", "2030-01-06T22:00:00Z", 4, 20),
    ]);
    expect(screen.queryByTestId("leitor")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Domingo 06\/01/ }));
    await act(async () => {});
    expect(screen.getByText(/Entraram 4 de 20/)).toBeTruthy();
    expect(screen.getByTestId("leitor")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "trocar" }));
    expect(screen.queryByTestId("leitor")).toBeNull();
  });

  it("a leitura consulta pelo QR e mostra o cartão", async () => {
    await montar();
    await lerQr("QR-1");
    expect(mocks.consultarIngresso).toHaveBeenCalledWith("e1", { sessaoId: "s1", qr: "QR-1" });
    expect(screen.getByText("Ingresso válido")).toBeTruthy();
    expect(screen.getByTestId("leitor").dataset.pausado).toBe("true");
  });

  it("confirmar registra a entrada, atualiza o contador e toca o bipe", async () => {
    await montar();
    await lerQr("QR-1");
    mocks.confirmarEntrada.mockResolvedValue({ checkinId: "c1", cartao: cartaoValido, contagem: { entraram: 2, total: 3 } });
    mocks.listarMinhasEntradas.mockResolvedValue([entrada]);
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mocks.confirmarEntrada).toHaveBeenCalledOnce();
    expect(mocks.confirmarEntrada).toHaveBeenCalledWith("e1", { sessaoId: "s1", ingressoId: "i1" });
    expect(tocarBipe).toHaveBeenCalledWith("sucesso");
    expect(screen.getByText("Entrada registrada")).toBeTruthy();
    expect(screen.getByText(/Entraram 2 de 3/)).toBeTruthy();
    expect(screen.getByText("Beatriz Souza")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.queryByText("Entrada registrada")).toBeNull();
    expect(screen.getByTestId("leitor").dataset.pausado).toBe("false");
  });

  it("toque duplo em Confirmar gera uma chamada só", async () => {
    await montar();
    await lerQr("QR-1");
    mocks.confirmarEntrada.mockReturnValue(new Promise(() => {}));
    const botao = screen.getByRole("button", { name: "Confirmar entrada" });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(mocks.confirmarEntrada).toHaveBeenCalledOnce();
  });

  it("o mesmo QR logo depois de confirmar não consulta de novo; outro código sim", async () => {
    await montar();
    await lerQr("QR-1");
    mocks.confirmarEntrada.mockResolvedValue({ checkinId: "c1", cartao: cartaoValido, contagem: { entraram: 2, total: 3 } });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    mocks.consultarIngresso.mockClear();
    await lerQr("QR-1");
    expect(mocks.consultarIngresso).not.toHaveBeenCalled();
    await lerQr("QR-2");
    expect(mocks.consultarIngresso).toHaveBeenCalledOnce();
  });

  it("conflito troca o cartão e toca o bipe de erro", async () => {
    await montar();
    await lerQr("QR-1");
    const usado: CartaoCheckin = {
      situacao: "JA_UTILIZADO",
      ingresso,
      ultimaEntrada: { em: "2026-12-06T22:12:00Z", porNome: "Renata", tipo: "VALIDO" },
    };
    const erro = new ErroApiMapa("A situação mudou");
    erro.code = "CHECKIN_SITUACAO_MUDOU";
    erro.details = { cartao: usado };
    mocks.confirmarEntrada.mockRejectedValue(erro);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {});
    expect(screen.getByText("Já utilizado")).toBeTruthy();
    expect(tocarBipe).toHaveBeenCalledWith("erro");
  });

  it("erro de rede mantém o cartão aberto com a mensagem", async () => {
    await montar();
    await lerQr("QR-1");
    mocks.confirmarEntrada.mockRejectedValue(new TypeError("falhou"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {});
    expect(screen.getByText("Sem conexão. Tente de novo.")).toBeTruthy();
    expect(screen.getByText("Ingresso válido")).toBeTruthy();
  });

  it("cartão que não é válido toca o bipe de erro ao abrir", async () => {
    mocks.consultarIngresso.mockResolvedValue({ situacao: "CANCELADO", ingresso });
    await montar();
    await lerQr("QR-1");
    expect(tocarBipe).toHaveBeenCalledWith("erro");
  });

  it("o número digitado é normalizado antes de consultar", async () => {
    await montar();
    fireEvent.change(screen.getByLabelText("Digitar número do ingresso"), { target: { value: "k7q4-82mx" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await act(async () => {});
    expect(mocks.consultarIngresso).toHaveBeenCalledWith("e1", { sessaoId: "s1", numero: "K7Q482MX" });
  });

  it("número inválido avisa e não chama a API", async () => {
    await montar();
    fireEvent.change(screen.getByLabelText("Digitar número do ingresso"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await act(async () => {});
    expect(screen.getByText("Número inválido: são 8 letras e números")).toBeTruthy();
    expect(mocks.consultarIngresso).not.toHaveBeenCalled();
  });

  it("falha ao carregar sessões oferece tentar de novo", async () => {
    mocks.listarSessoesCheckin.mockRejectedValueOnce(new TypeError("x"));
    render(<TelaCheckIn modo="PAINEL" cliente={clientePainel} eventId="e1" />);
    await act(async () => {});
    expect(screen.getByText("Sem conexão. Tente de novo.")).toBeTruthy();
    mocks.listarSessoesCheckin.mockResolvedValue({ evento: { id: "e1", nome: "Festa" }, sessoes: UMA_SESSAO });
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await act(async () => {});
    expect(screen.getByText(/Entraram 1 de 3/)).toBeTruthy();
  });

  it("desfazer pede confirmação, chama a API e recarrega a lista", async () => {
    mocks.listarMinhasEntradas.mockResolvedValueOnce([entrada]);
    await montar();
    mocks.desfazerEntrada.mockResolvedValue({ contagem: { entraram: 0, total: 3 } });
    mocks.listarMinhasEntradas.mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(screen.getByText("Desfazer a entrada de Beatriz Souza, B12?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sim, desfazer" }));
    await act(async () => {});
    expect(mocks.desfazerEntrada).toHaveBeenCalledWith("e1", "c1");
    await waitFor(() => expect(screen.queryByText("Beatriz Souza")).toBeNull());
    expect(screen.getByText(/Entraram 0 de 3/)).toBeTruthy();
  });

  it("desfazer com reentrada mostra o aviso na linha", async () => {
    mocks.listarMinhasEntradas.mockResolvedValue([entrada]);
    await montar();
    const erro = new ErroApiMapa("Desfaça antes a reentrada");
    erro.code = "CHECKIN_TEM_REENTRADA";
    mocks.desfazerEntrada.mockRejectedValue(erro);
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    fireEvent.click(screen.getByRole("button", { name: "Sim, desfazer" }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toBe("Desfaça antes a reentrada");
  });
});

describe("TelaCheckIn - correção 1/5", () => {
  const DUAS = [
    sessao("s1", "2030-01-05T22:00:00Z", "2030-01-06T01:00:00Z", 0, 10),
    sessao("s2", "2030-01-06T19:00:00Z", "2030-01-06T22:00:00Z", 4, 20),
  ];

  it("consulta que volta depois de trocar de sessão não abre cartão", async () => {
    let resolver!: (c: CartaoCheckin) => void;
    mocks.consultarIngresso.mockReturnValue(new Promise<CartaoCheckin>((r) => (resolver = r)));
    await montar(DUAS);
    fireEvent.click(screen.getByRole("button", { name: /Sábado 05\/01/ }));
    await act(async () => {});
    await lerQr("QR-1");
    fireEvent.click(screen.getByRole("button", { name: "trocar" }));
    fireEvent.click(screen.getByRole("button", { name: /Domingo 06\/01/ }));
    await act(async () => {});
    await act(async () => resolver(cartaoValido));
    expect(screen.queryByText("Ingresso válido")).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirmar entrada" })).toBeNull();
    expect(mocks.confirmarEntrada).not.toHaveBeenCalled();
  });

  it("lista da sessão anterior que chega tarde não substitui a da atual", async () => {
    let resolverS1!: (l: EntradaCheckinResumo[]) => void;
    mocks.listarMinhasEntradas.mockImplementation((_e, sessaoId) =>
      sessaoId === "s1"
        ? new Promise<EntradaCheckinResumo[]>((r) => (resolverS1 = r))
        : Promise.resolve([{ ...entrada, id: "c2", participantName: "Gabriela Lima" }]),
    );
    await montar(DUAS);
    fireEvent.click(screen.getByRole("button", { name: /Sábado 05\/01/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "trocar" }));
    fireEvent.click(screen.getByRole("button", { name: /Domingo 06\/01/ }));
    await act(async () => {});
    await act(async () => resolverS1([{ ...entrada, participantName: "Antiga Silva" }]));
    expect(screen.getByText("Gabriela Lima")).toBeTruthy();
    expect(screen.queryByText("Antiga Silva")).toBeNull();
  });

  it("durante Entrada registrada o Buscar fica desabilitado e o número não é enviado", async () => {
    await montar();
    await lerQr("QR-1");
    mocks.confirmarEntrada.mockResolvedValue({ checkinId: "c1", cartao: cartaoValido, contagem: { entraram: 2, total: 3 } });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("Entrada registrada")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Buscar" }) as HTMLButtonElement).disabled).toBe(true);
    mocks.consultarIngresso.mockClear();
    const campo = screen.getByLabelText("Digitar número do ingresso");
    fireEvent.change(campo, { target: { value: "K7Q482MX" } });
    fireEvent.submit(campo.closest("form")!);
    await act(async () => {});
    expect(mocks.consultarIngresso).not.toHaveBeenCalled();
  });

  it("desfazer com erro de classe inesperada mostra aviso genérico na linha", async () => {
    mocks.listarMinhasEntradas.mockResolvedValue([entrada]);
    await montar();
    const erro = new ErroApiMapa("A situação mudou");
    erro.code = "CHECKIN_SITUACAO_MUDOU";
    erro.details = { cartao: cartaoValido };
    mocks.desfazerEntrada.mockRejectedValue(erro);
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    fireEvent.click(screen.getByRole("button", { name: "Sim, desfazer" }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível desfazer. Tente de novo.");
  });
});

describe("TelaCheckIn - prazo e operações abandonadas", () => {
  // Deixa a confirmação do cartão aberto pendente e devolve quem a resolve.
  async function confirmarPendente(): Promise<(r: RespostaEntradaCheckin) => void> {
    let resolver!: (r: RespostaEntradaCheckin) => void;
    mocks.confirmarEntrada.mockReturnValueOnce(new Promise<RespostaEntradaCheckin>((r) => (resolver = r)));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {});
    return resolver;
  }

  it("durante a consulta mostra Consultando…", async () => {
    mocks.consultarIngresso.mockReturnValue(new Promise<CartaoCheckin>(() => {}));
    await montar();
    await lerQr("QR-1");
    expect(screen.getByRole("status").textContent).toBe("Consultando…");
  });

  it("Cancelar com a confirmação pendente fecha o cartão, libera a tela e descarta a resposta atrasada", async () => {
    await montar();
    await lerQr("QR-A");
    const resolverA = await confirmarPendente();

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await act(async () => {});
    expect(screen.queryByText("Ingresso válido")).toBeNull();
    expect(screen.getByTestId("leitor").dataset.pausado).toBe("false");
    expect((screen.getByRole("button", { name: "Buscar" }) as HTMLButtonElement).disabled).toBe(false);

    mocks.consultarIngresso.mockClear();
    mocks.consultarIngresso.mockResolvedValue(cartaoB);
    await lerQr("QR-B");
    expect(mocks.consultarIngresso).toHaveBeenCalledWith("e1", { sessaoId: "s1", qr: "QR-B" });
    expect(screen.getByText("Carla Dias")).toBeTruthy();

    // A entrada de A foi gravada: a lista e a contagem mostram isso, mas o cartão de B não muda.
    mocks.listarMinhasEntradas.mockResolvedValue([entrada]);
    await act(async () => resolverA(respostaA));
    expect(tocarBipe).not.toHaveBeenCalledWith("sucesso");
    expect(screen.queryByText("Entrada registrada")).toBeNull();
    expect(screen.getByText("Carla Dias")).toBeTruthy();
    expect(screen.getByText(/Entraram 2 de 3/)).toBeTruthy();
    expect(screen.getByText("Beatriz Souza")).toBeTruthy();
  });

  it("resposta atrasada de A depois de trocar e voltar à mesma sessão não mexe no cartão de B", async () => {
    await montar();
    await lerQr("QR-A");
    const resolverA = await confirmarPendente();

    fireEvent.click(screen.getByRole("button", { name: "trocar" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: /Domingo 06\/12/ }));
    await act(async () => {});
    mocks.consultarIngresso.mockResolvedValue(cartaoB);
    await lerQr("QR-B");
    expect(screen.getByText("Carla Dias")).toBeTruthy();

    await act(async () => resolverA(respostaA));
    expect(screen.getByText("Carla Dias")).toBeTruthy();
    expect(screen.getByText("Ingresso válido")).toBeTruthy();
    expect(screen.queryByText("Entrada registrada")).toBeNull();
    expect(tocarBipe).not.toHaveBeenCalledWith("sucesso");

    mocks.confirmarEntrada.mockResolvedValue({ ...respostaA, checkinId: "c2", cartao: cartaoB });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {});
    expect(mocks.confirmarEntrada).toHaveBeenLastCalledWith("e1", { sessaoId: "s1", ingressoId: "i2" });
  });

  it("o fim da confirmação abandonada não destrava a confirmação de B em andamento", async () => {
    await montar();
    await lerQr("QR-A");
    const resolverA = await confirmarPendente();

    fireEvent.click(screen.getByRole("button", { name: "trocar" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: /Domingo 06\/12/ }));
    await act(async () => {});
    mocks.consultarIngresso.mockResolvedValue(cartaoB);
    await lerQr("QR-B");
    mocks.confirmarEntrada.mockReturnValueOnce(new Promise<RespostaEntradaCheckin>(() => {}));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {});

    await act(async () => resolverA(respostaA));
    const botao = screen.getByRole("button", { name: "Confirmar entrada" }) as HTMLButtonElement;
    expect(botao.disabled).toBe(true);
    fireEvent.click(botao);
    expect(mocks.confirmarEntrada).toHaveBeenCalledTimes(2);
  });
});

describe("TelaCheckIn - layout no celular", () => {
  it("sem cartão não há folha; com o cartão aberto ele fica na folha fixa embaixo e o leitor continua montado", async () => {
    await montar();
    const leitor = screen.getByTestId("leitor");
    expect(screen.queryByTestId("folha-cartao")).toBeNull();

    await lerQr("QR-1");

    const folha = screen.getByTestId("folha-cartao");
    expect(folha.className).toContain("fixed");
    expect(folha.className).toContain("inset-x-0");
    expect(folha.className).toContain("bottom-0");
    expect(folha.className).toContain("max-h-[85vh]");
    expect(folha.className).toContain("overflow-y-auto");
    expect(folha.contains(screen.getByText("Ingresso válido"))).toBe(true);
    expect(folha.contains(screen.getByRole("button", { name: "Confirmar entrada" }))).toBe(true);
    expect(screen.getByTestId("leitor")).toBe(leitor);
  });

  it("Entrada registrada aparece na folha fixa, com o leitor montado", async () => {
    await montar();
    const leitor = screen.getByTestId("leitor");
    await lerQr("QR-1");
    mocks.confirmarEntrada.mockResolvedValue(respostaA);
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId("folha-cartao").contains(screen.getByText("Entrada registrada"))).toBe(true);
    expect(screen.getByTestId("leitor")).toBe(leitor);
  });

  it("Consultando… aparece na folha fixa", async () => {
    mocks.consultarIngresso.mockReturnValue(new Promise<CartaoCheckin>(() => {}));
    await montar();
    await lerQr("QR-1");
    expect(screen.getByTestId("folha-cartao").contains(screen.getByRole("status"))).toBe(true);
  });

  it("a camada do check-in é desenhada direto no body, fora do Shell", async () => {
    mocks.listarSessoesCheckin.mockResolvedValue({ evento: { id: "e1", nome: "Festa" }, sessoes: UMA_SESSAO });
    const { container } = render(<TelaCheckIn modo="PAINEL" cliente={clientePainel} eventId="e1" />);
    await act(async () => {});
    const camada = screen.getByTestId("camada-check-in");
    expect(camada.parentElement).toBe(document.body);
    expect(container.contains(camada)).toBe(false);
    expect(camada.className).toContain("fixed");
    expect(camada.className).toContain("z-50");
  });

  it("renderiza no servidor e hidrata sem erro antes de passar a camada para o body", async () => {
    mocks.listarSessoesCheckin.mockResolvedValue({ evento: { id: "e1", nome: "Festa" }, sessoes: UMA_SESSAO });
    const erroConsole = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToString(<TelaCheckIn modo="PAINEL" cliente={clientePainel} eventId="e1" />);
    expect(html).toContain('data-testid="camada-check-in"');
    expect(html).toContain("Carregando…");

    const raiz = document.createElement("div");
    raiz.innerHTML = html;
    document.body.appendChild(raiz);
    let root!: ReturnType<typeof hydrateRoot>;
    try {
      await act(async () => {
        root = hydrateRoot(raiz, <TelaCheckIn modo="PAINEL" cliente={clientePainel} eventId="e1" />);
      });
      expect(erroConsole).not.toHaveBeenCalled();
      expect(screen.getByTestId("camada-check-in").parentElement).toBe(document.body);
      expect(raiz.childElementCount).toBe(0);
      expect(screen.getByText(/Entraram 1 de 3/)).toBeTruthy();
    } finally {
      act(() => root.unmount());
      raiz.remove();
      erroConsole.mockRestore();
    }
  });
});

describe("TelaCheckIn - erro de QR e conflito", () => {
  function erroConflito(cartao: CartaoCheckin): ErroApiMapa {
    const erro = new ErroApiMapa("A situação mudou");
    erro.code = "CHECKIN_SITUACAO_MUDOU";
    erro.details = { cartao };
    return erro;
  }
  const usado: CartaoCheckin = {
    situacao: "JA_UTILIZADO",
    ingresso,
    ultimaEntrada: { em: "2026-12-06T22:12:00Z", porNome: "Renata", tipo: "VALIDO" },
  };

  it("QR que deu erro na consulta não é consultado de novo enquanto continua na frente da câmera", async () => {
    mocks.consultarIngresso.mockRejectedValue(new TypeError("falhou"));
    await montar();
    await lerQr("QR-1");
    expect(screen.getByText("Sem conexão. Tente de novo.")).toBeTruthy();
    expect(mocks.consultarIngresso).toHaveBeenCalledOnce();

    await lerQr("QR-1");
    expect(mocks.consultarIngresso).toHaveBeenCalledOnce();

    mocks.consultarIngresso.mockResolvedValue(cartaoB);
    await lerQr("QR-2");
    expect(mocks.consultarIngresso).toHaveBeenCalledTimes(2);
  });

  it("conflito ao confirmar recarrega a lista e a contagem", async () => {
    await montar();
    await lerQr("QR-1");
    mocks.confirmarEntrada.mockRejectedValue(erroConflito(usado));
    mocks.listarMinhasEntradas.mockResolvedValue([entrada]);
    mocks.listarSessoesCheckin.mockResolvedValue({
      evento: { id: "e1", nome: "Festa" },
      sessoes: [sessao("s1", "2026-12-06T22:00:00Z", "2026-12-07T01:00:00Z", 2, 3)],
    });

    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    await act(async () => {});

    expect(screen.getByText("Já utilizado")).toBeTruthy();
    expect(screen.getByText("Beatriz Souza")).toBeTruthy();
    expect(screen.getByText(/Entraram 2 de 3/)).toBeTruthy();
  });

  it("conflito ao liberar reentrada também recarrega a lista e a contagem", async () => {
    mocks.consultarIngresso.mockResolvedValue(usado);
    await montar();
    await lerQr("QR-1");
    fireEvent.click(screen.getByRole("button", { name: "Liberar reentrada" }));
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Foi ao carro" } });
    mocks.liberarReentrada.mockRejectedValue(erroConflito({ situacao: "CANCELADO", ingresso }));
    mocks.listarMinhasEntradas.mockClear();
    mocks.listarSessoesCheckin.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Confirmar reentrada" }));
    await act(async () => {});

    expect(screen.getByText("Ingresso cancelado")).toBeTruthy();
    expect(mocks.listarMinhasEntradas).toHaveBeenCalledWith("e1", "s1");
    expect(mocks.listarSessoesCheckin).toHaveBeenCalledWith("e1");
  });
});

describe("TelaCheckIn - áudio no iPhone", () => {
  it("Buscar, Confirmar entrada e Confirmar reentrada desbloqueiam o áudio no próprio toque", async () => {
    mocks.consultarIngresso.mockReturnValue(new Promise<CartaoCheckin>(() => {}));
    await montar();
    fireEvent.change(screen.getByLabelText("Digitar número do ingresso"), { target: { value: "K7Q482MX" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    expect(desbloquearAudio).toHaveBeenCalledTimes(1);
    cleanup();

    mocks.consultarIngresso.mockResolvedValue(cartaoValido);
    mocks.confirmarEntrada.mockReturnValue(new Promise<RespostaEntradaCheckin>(() => {}));
    await montar();
    await lerQr("QR-1");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    expect(desbloquearAudio).toHaveBeenCalledTimes(2);
    cleanup();

    mocks.consultarIngresso.mockResolvedValue({
      situacao: "JA_UTILIZADO",
      ingresso,
      ultimaEntrada: { em: "2026-12-06T22:12:00Z", porNome: "Renata", tipo: "VALIDO" },
    });
    mocks.liberarReentrada.mockReturnValue(new Promise<RespostaEntradaCheckin>(() => {}));
    await montar();
    await lerQr("QR-2");
    fireEvent.click(screen.getByRole("button", { name: "Liberar reentrada" }));
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Foi ao carro" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar reentrada" }));
    expect(desbloquearAudio).toHaveBeenCalledTimes(3);
  });
});

describe("TelaCheckIn - modos", () => {
  function erroLink(code: string): ErroApiMapa {
    const erro = new ErroApiMapa("link");
    erro.code = code;
    return erro;
  }

  function clienteFalso(sessoes: SessaoCheckin[] = UMA_SESSAO) {
    return {
      listarSessoes: vi.fn().mockResolvedValue({ evento: { id: "e1", nome: "Festa da Primavera" }, sessoes }),
      consultar: vi.fn().mockResolvedValue(cartaoValido),
      confirmar: vi.fn(),
      reentrada: vi.fn(),
      desfazer: vi.fn(),
      ultimasEntradas: vi.fn().mockResolvedValue([]),
    } satisfies Record<keyof ClienteCheckin, unknown> as unknown as ClienteCheckin & { [K in keyof ClienteCheckin]: ReturnType<typeof vi.fn> };
  }

  it("painel: Link da portaria abre o quadro e o título da lista é o do painel", async () => {
    await montar();
    expect(screen.getByText("Minhas últimas entradas")).toBeTruthy();
    expect(screen.queryByText("quadro do link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Link da portaria" }));
    expect(screen.getByText(/quadro do link/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "fechar quadro" }));
    expect(screen.queryByText(/quadro do link/)).toBeNull();
  });

  it("portaria: mostra o nome do evento, sem Sair e com o título do celular", async () => {
    const cliente = clienteFalso();
    render(<TelaCheckIn modo="PORTARIA" cliente={cliente} onLinkEncerrado={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByText("Festa da Primavera")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sair" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Link da portaria" })).toBeNull();
    expect(screen.getByText("Últimas entradas deste celular")).toBeTruthy();
  });

  it("portaria: uma leitura chama cliente.consultar", async () => {
    const cliente = clienteFalso();
    render(<TelaCheckIn modo="PORTARIA" cliente={cliente} onLinkEncerrado={vi.fn()} />);
    await act(async () => {});
    await lerQr("QR-1");
    expect(cliente.consultar).toHaveBeenCalledWith({ sessaoId: "s1", qr: "QR-1" });
  });

  it("portaria: listarSessoes com link encerrado chama onLinkEncerrado", async () => {
    const cliente = clienteFalso();
    cliente.listarSessoes.mockRejectedValue(erroLink("LINK_PORTARIA_ENCERRADO"));
    const onLinkEncerrado = vi.fn();
    render(<TelaCheckIn modo="PORTARIA" cliente={cliente} onLinkEncerrado={onLinkEncerrado} />);
    await act(async () => {});
    expect(onLinkEncerrado).toHaveBeenCalledTimes(1);
  });

  it("portaria: confirmar com link inválido chama onLinkEncerrado", async () => {
    const cliente = clienteFalso();
    cliente.confirmar.mockRejectedValue(erroLink("LINK_PORTARIA_INVALIDO"));
    const onLinkEncerrado = vi.fn();
    render(<TelaCheckIn modo="PORTARIA" cliente={cliente} onLinkEncerrado={onLinkEncerrado} />);
    await act(async () => {});
    await lerQr("QR-1");
    fireEvent.click(screen.getByRole("button", { name: /confirmar/i }));
    await act(async () => {});
    expect(onLinkEncerrado).toHaveBeenCalledTimes(1);
  });

  it("portaria: sem sessões mostra o aviso sem Sair", async () => {
    const cliente = clienteFalso([]);
    render(<TelaCheckIn modo="PORTARIA" cliente={cliente} onLinkEncerrado={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByText("Nenhuma sessão disponível para check-in.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sair" })).toBeNull();
  });

  it("painel: com o quadro do link aberto o leitor fica pausado e volta ao fechar", async () => {
    await montar();
    expect(screen.getByTestId("leitor").getAttribute("data-pausado")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Link da portaria" }));
    expect(screen.getByTestId("leitor").getAttribute("data-pausado")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "fechar quadro" }));
    expect(screen.getByTestId("leitor").getAttribute("data-pausado")).toBe("false");
  });

  it("portaria: o texto do vazio fala do celular", async () => {
    const cliente = clienteFalso();
    render(<TelaCheckIn modo="PORTARIA" cliente={cliente} onLinkEncerrado={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByText("Nenhuma entrada registrada neste celular nesta sessão.")).toBeTruthy();
  });

  it("painel: o texto do vazio continua falando de você", async () => {
    await montar();
    expect(screen.getByText("Nenhuma entrada registrada por você nesta sessão.")).toBeTruthy();
  });
});
