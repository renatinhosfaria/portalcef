// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { desbloquearAudio } from "./bipe";
import { criarDetectorQr } from "./detector-qr";
import { LeitorQr } from "./leitor-qr";

vi.mock("./detector-qr", () => ({ criarDetectorQr: vi.fn() }));
vi.mock("./bipe", () => ({ desbloquearAudio: vi.fn() }));

const detectar = vi.fn();
const parar = vi.fn();
const getUserMedia = vi.fn();

async function ligar() {
  fireEvent.click(screen.getByRole("button", { name: "Ligar câmera" }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  detectar.mockReset().mockResolvedValue(null);
  parar.mockReset();
  getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop: parar }] });
  vi.mocked(criarDetectorQr).mockReset().mockResolvedValue({ detectar });
  vi.mocked(desbloquearAudio).mockClear();
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("LeitorQr", () => {
  it("mostra o botão antes de ligar e pede câmera traseira", async () => {
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    expect(getUserMedia).not.toHaveBeenCalled();
    await ligar();
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: "environment" } });
  });

  it("o toque em Ligar câmera desbloqueia o áudio dos bipes", async () => {
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Ligar câmera" }));
    // No próprio toque: o iPhone só libera o áudio durante o gesto.
    expect(desbloquearAudio).toHaveBeenCalledOnce();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  });

  it("explica quando a câmera está bloqueada", async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error("x"), { name: "NotAllowedError" }));
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    expect(
      screen.getByText("A câmera está bloqueada. Libere o acesso nas configurações do navegador e toque em Ligar câmera de novo. Enquanto isso, digite o número do ingresso."),
    ).toBeTruthy();
  });

  it("explica quando não há câmera", async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error("x"), { name: "NotFoundError" }));
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    expect(screen.getByText("Este aparelho não tem câmera disponível. Digite o número do ingresso.")).toBeTruthy();
  });

  it("usa texto genérico para outros erros", async () => {
    getUserMedia.mockRejectedValue(new Error("qualquer"));
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    expect(screen.getByText("Não foi possível abrir a câmera. Digite o número do ingresso.")).toBeTruthy();
  });

  it("chama aoLer com o código detectado", async () => {
    detectar.mockResolvedValue("evento:x");
    const aoLer = vi.fn();
    render(<LeitorQr pausado={false} aoLer={aoLer} />);
    await ligar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(aoLer).toHaveBeenCalledWith("evento:x");
  });

  it("não lê enquanto estiver pausado", async () => {
    detectar.mockResolvedValue("evento:x");
    const aoLer = vi.fn();
    render(<LeitorQr pausado aoLer={aoLer} />);
    await ligar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(detectar).not.toHaveBeenCalled();
    expect(aoLer).not.toHaveBeenCalled();
  });

  it("para as trilhas ao desmontar", async () => {
    const { unmount } = render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    unmount();
    expect(parar).toHaveBeenCalled();
  });
  it("para as trilhas se desmontar enquanto o getUserMedia está pendente", async () => {
    let resolver: (s: unknown) => void = () => undefined;
    getUserMedia.mockReturnValue(new Promise((r) => (resolver = r)));
    const { unmount } = render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    unmount();
    await act(async () => {
      resolver({ getTracks: () => [{ stop: parar }] });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(parar).toHaveBeenCalled();
  });

  it("ignora o segundo toque enquanto a câmera está ligando", async () => {
    getUserMedia.mockReturnValue(new Promise(() => undefined));
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    const botao = screen.getByRole("button", { name: "Ligar câmera" });
    fireEvent.click(botao);
    fireEvent.click(botao);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("a prévia da câmera tem altura máxima e recorte quadrado", async () => {
    const { container } = render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    const video = container.querySelector("video")!;
    expect(video.className).toContain("aspect-square");
    expect(video.className).toContain("max-h-[40vh]");
    expect(video.className).toContain("max-w-[40vh]");
    expect(video.className).toContain("object-cover");
  });

  it("desliga a câmera e avisa quando o detector falha", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    detectar.mockRejectedValue(new Error("wasm 404"));
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByText("Não foi possível ler QR neste aparelho. Digite o número do ingresso.")).toBeTruthy();
    expect(parar).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Ligar câmera" })).toBeTruthy();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("LeitorQr - detector", () => {
  it("vídeo ainda sem quadro (InvalidStateError) só pula o ciclo, sem desligar a câmera", async () => {
    const erroConsole = vi.spyOn(console, "error").mockImplementation(() => undefined);
    detectar.mockRejectedValueOnce(new DOMException("Invalid element or state.", "InvalidStateError")).mockResolvedValue("evento:x");
    const aoLer = vi.fn();
    render(<LeitorQr pausado={false} aoLer={aoLer} />);
    await ligar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(detectar).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ligar câmera" })).toBeNull();
    expect(parar).not.toHaveBeenCalled();
    expect(erroConsole).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(aoLer).toHaveBeenCalledWith("evento:x");
  });

  it("pré-carrega o detector ao montar e reaproveita a mesma promessa ao ligar", async () => {
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(criarDetectorQr).toHaveBeenCalledTimes(1);
    await ligar();
    expect(criarDetectorQr).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Ligar câmera" })).toBeNull();
  });

  it("se a pré-carga falhar, Ligar câmera tenta criar o detector de novo", async () => {
    vi.mocked(criarDetectorQr).mockRejectedValueOnce(new Error("rede"));
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await ligar();
    expect(criarDetectorQr).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Ligar câmera" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("LeitorQr - tela acesa e troca de app", () => {
  function fingirTelaAcesa() {
    const soltar = vi.fn().mockResolvedValue(undefined);
    const pedir = vi.fn().mockResolvedValue({ release: soltar });
    Object.defineProperty(navigator, "wakeLock", { value: { request: pedir }, configurable: true });
    return { pedir, soltar };
  }

  async function mudarVisibilidade(estado: DocumentVisibilityState) {
    Object.defineProperty(document, "visibilityState", { value: estado, configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  afterEach(() => {
    delete (navigator as { wakeLock?: unknown }).wakeLock;
    delete (document as { visibilityState?: unknown }).visibilityState;
  });

  it("pede a tela acesa de novo quando a página volta a ficar visível com a câmera ligada", async () => {
    const { pedir } = fingirTelaAcesa();
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await mudarVisibilidade("visible");
    expect(pedir).not.toHaveBeenCalled();
    await ligar();
    expect(pedir).toHaveBeenCalledTimes(1);
    await mudarVisibilidade("hidden");
    expect(pedir).toHaveBeenCalledTimes(1);
    await mudarVisibilidade("visible");
    expect(pedir).toHaveBeenCalledTimes(2);
    expect(pedir).toHaveBeenLastCalledWith("screen");
  });

  it("ao desmontar, solta a tela acesa e para de ouvir a visibilidade", async () => {
    const { pedir, soltar } = fingirTelaAcesa();
    const { unmount } = render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    unmount();
    expect(soltar).toHaveBeenCalled();
    await mudarVisibilidade("visible");
    expect(pedir).toHaveBeenCalledTimes(1);
  });

  it("quando a trilha da câmera termina, volta o botão Ligar câmera e para de ler", async () => {
    const trilha: { stop: Mock; onended: (() => void) | null } = { stop: parar, onended: null };
    getUserMedia.mockResolvedValue({ getTracks: () => [trilha] });
    const { pedir, soltar } = fingirTelaAcesa();
    render(<LeitorQr pausado={false} aoLer={vi.fn()} />);
    await ligar();
    expect(screen.queryByRole("button", { name: "Ligar câmera" })).toBeNull();

    await act(async () => {
      trilha.onended?.();
    });

    expect(screen.getByRole("button", { name: "Ligar câmera" })).toBeTruthy();
    expect(soltar).toHaveBeenCalled();
    detectar.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(detectar).not.toHaveBeenCalled();
    await mudarVisibilidade("visible");
    expect(pedir).toHaveBeenCalledTimes(1);
  });
});
