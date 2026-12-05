/** Tempo em que o mesmo código, ainda à vista da câmera, é ignorado. */
export const JANELA_REPETICAO_MS = 2000;

/**
 * Evita que o mesmo QR, mantido na frente da câmera, seja lido várias vezes.
 * Só o último código conta: outro código é sempre aceito.
 */
export function criarFiltroLeitura(janelaMs: number = JANELA_REPETICAO_MS) {
  let ultimo: string | null = null;
  let vistoEm = 0;

  return {
    /** Falso se for o último código e ele foi visto há menos de `janelaMs`. Toda leitura dele renova o "visto". */
    aceitar(codigo: string, agora: number): boolean {
      const repetido = codigo === ultimo && agora - vistoEm < janelaMs;
      if (codigo === ultimo) vistoEm = agora;
      return !repetido;
    },
    /** Chamado ao fechar o cartão do resultado. */
    marcar(codigo: string, agora: number): void {
      ultimo = codigo;
      vistoEm = agora;
    },
  };
}
