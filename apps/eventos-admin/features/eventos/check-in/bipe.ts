type ContextoAudio = typeof AudioContext;

function tom(ctx: AudioContext, frequencia: number, inicio: number, duracao: number) {
  const oscilador = ctx.createOscillator();
  const ganho = ctx.createGain();
  oscilador.frequency.value = frequencia;
  ganho.gain.value = 0.2;
  oscilador.connect(ganho);
  ganho.connect(ctx.destination);
  oscilador.start(ctx.currentTime + inicio);
  oscilador.stop(ctx.currentTime + inicio + duracao);
}

/** Bipe de sucesso (um tom agudo) ou de erro (dois tons graves). Nunca lança. */
export function tocarBipe(tipo: "sucesso" | "erro"): void {
  try {
    const Contexto: ContextoAudio | undefined =
      globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: ContextoAudio }).webkitAudioContext;
    if (Contexto) {
      const ctx = new Contexto();
      if (tipo === "sucesso") {
        tom(ctx, 880, 0, 0.12);
      } else {
        tom(ctx, 220, 0, 0.12);
        tom(ctx, 220, 0.18, 0.12);
      }
      setTimeout(() => void ctx.close().catch(() => undefined), 600);
    }
  } catch {
    // Som é só um reforço: qualquer falha é ignorada.
  }
  try {
    navigator.vibrate?.(tipo === "sucesso" ? 80 : [80, 60, 80]);
  } catch {
    // Vibração indisponível.
  }
}
