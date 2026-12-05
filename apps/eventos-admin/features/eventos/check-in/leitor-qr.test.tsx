// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { criarDetectorQr } from "./detector-qr";
import { LeitorQr } from "./leitor-qr";

vi.mock("./detector-qr", () => ({ criarDetectorQr: vi.fn() }));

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
  vi.mocked(criarDetectorQr).mockResolvedValue({ detectar });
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
