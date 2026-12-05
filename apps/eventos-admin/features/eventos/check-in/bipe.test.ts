import { afterEach, describe, expect, it, vi } from "vitest";

// O contexto de áudio fica guardado no módulo: cada teste carrega uma cópia nova.
async function carregarBipe(): Promise<typeof import("./bipe")> {
  vi.resetModules();
  return import("./bipe");
}

function fingirAudioContext(estadoInicial: AudioContextState = "running") {
  const criados: ContextoFalso[] = [];
  const resume = vi.fn(async () => undefined);
  const close = vi.fn(async () => undefined);
  const createOscillator = vi.fn(() => ({ frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }));
  class ContextoFalso {
    state: AudioContextState = estadoInicial;
    currentTime = 0;
    destination = {};
    resume = resume;
    close = close;
    createOscillator = createOscillator;
    createGain = () => ({ gain: { value: 0 }, connect: vi.fn() });
    constructor() {
      criados.push(this);
    }
  }
  vi.stubGlobal("AudioContext", ContextoFalso);
  return { criados, resume, close, createOscillator };
}

describe("bipe", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("não lança sem AudioContext", async () => {
    const { desbloquearAudio, tocarBipe } = await carregarBipe();
    expect(() => desbloquearAudio()).not.toThrow();
    expect(() => tocarBipe("erro")).not.toThrow();
    expect(() => tocarBipe("sucesso")).not.toThrow();
  });

  it("não lança quando o AudioContext falha", async () => {
    vi.stubGlobal("AudioContext", function () {
      throw new Error("bloqueado");
    });
    const { desbloquearAudio, tocarBipe } = await carregarBipe();
    expect(() => desbloquearAudio()).not.toThrow();
    expect(() => tocarBipe("sucesso")).not.toThrow();
  });

  it("desbloquearAudio cria o contexto e chama resume", async () => {
    const { criados, resume } = fingirAudioContext("suspended");
    const { desbloquearAudio } = await carregarBipe();
    desbloquearAudio();
    expect(criados).toHaveLength(1);
    expect(resume).toHaveBeenCalledOnce();
  });

  it("um único contexto serve ao desbloqueio e aos bipes, e não é fechado", async () => {
    vi.useFakeTimers();
    const { criados, close, createOscillator } = fingirAudioContext();
    const { desbloquearAudio, tocarBipe } = await carregarBipe();
    desbloquearAudio();
    tocarBipe("sucesso");
    tocarBipe("erro");
    vi.advanceTimersByTime(2000);
    expect(criados).toHaveLength(1);
    expect(createOscillator).toHaveBeenCalledTimes(3);
    expect(close).not.toHaveBeenCalled();
  });

  it("com o contexto suspenso, tenta retomar e não agenda um bipe que tocaria atrasado", async () => {
    const { resume, createOscillator } = fingirAudioContext("suspended");
    const { tocarBipe } = await carregarBipe();
    tocarBipe("erro");
    expect(resume).toHaveBeenCalledOnce();
    expect(createOscillator).not.toHaveBeenCalled();
  });

  it("contexto fechado é recriado", async () => {
    const { criados } = fingirAudioContext();
    const { desbloquearAudio, tocarBipe } = await carregarBipe();
    desbloquearAudio();
    criados[0]!.state = "closed";
    tocarBipe("sucesso");
    expect(criados).toHaveLength(2);
  });

  it("resume que rejeita não lança nem vaza", async () => {
    const { resume } = fingirAudioContext("suspended");
    resume.mockRejectedValue(new Error("sem gesto"));
    const { desbloquearAudio, tocarBipe } = await carregarBipe();
    expect(() => desbloquearAudio()).not.toThrow();
    expect(() => tocarBipe("erro")).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });
});
