export const CHAVE_APARELHO = "essencia:portaria:aparelho";

const PADRAO_APARELHO = /^[0-9a-f]{32}$/;

/** Guarda o valor quando o `localStorage` não está disponível (modo privado): vale até recarregar a página. */
let aparelhoEmMemoria: string | null = null;

function gerarAparelho(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Identificador deste celular na portaria: 32 caracteres hexadecimais, estável entre visitas quando o navegador permite gravar. */
export function obterAparelho(): string {
  try {
    const gravado = localStorage.getItem(CHAVE_APARELHO);
    if (gravado && PADRAO_APARELHO.test(gravado)) return gravado;
  } catch {
    // Sem acesso ao armazenamento: cai no valor da memória.
  }
  aparelhoEmMemoria ??= gerarAparelho();
  try {
    localStorage.setItem(CHAVE_APARELHO, aparelhoEmMemoria);
  } catch {
    // O valor da memória segue valendo neste carregamento.
  }
  return aparelhoEmMemoria;
}
