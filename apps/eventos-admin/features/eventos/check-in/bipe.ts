type ContextoAudio = typeof AudioContext;

// Um contexto só, criado na primeira vez e reaproveitado. No iPhone, o som só sai de um contexto
// criado ou retomado durante um toque da pessoa; por isso os toques chamam `desbloquearAudio`.
let contexto: AudioContext | null = null;

function obterContexto(): AudioContext | null {
  if (contexto && contexto.state !== "closed") return contexto;
  const Contexto: ContextoAudio | undefined =
    globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: ContextoAudio }).webkitAudioContext;
  contexto = Contexto ? new Contexto() : null;
  return contexto;
}

function retomar(ctx: AudioContext) {
  void Promise.resolve(ctx.resume()).catch(() => undefined);
}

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

/** Chamar dentro de um toque ("Ligar câmera", "Buscar", "Confirmar…"): cria o contexto se faltar e o retoma. Nunca lança. */
export function desbloquearAudio(): void {
  try {
    const ctx = obterContexto();
    if (ctx) retomar(ctx);
  } catch {
    // Som é só um reforço: qualquer falha é ignorada.
  }
}

/** Bipe de sucesso (um tom agudo) ou de erro (dois tons graves). Nunca lança. */
export function tocarBipe(tipo: "sucesso" | "erro"): void {
  try {
    const ctx = obterContexto();
    if (ctx?.state === "running") {
      if (tipo === "sucesso") {
        tom(ctx, 880, 0, 0.12);
      } else {
        tom(ctx, 220, 0, 0.12);
        tom(ctx, 220, 0.18, 0.12);
      }
    } else if (ctx) {
      // Fora de um toque o navegador pode recusar; um tom agendado agora tocaria atrasado, quando o contexto voltasse.
      retomar(ctx);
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
