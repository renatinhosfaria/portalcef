import { baixarArquivo, compartilharOuBaixar } from "@essencia/components/eventos/pdf-ingresso";

/** Compartilha o arquivo pelo navegador; quando ele não deixa, baixa o mesmo arquivo. */
export async function compartilharArquivo(arquivo: File): Promise<"compartilhado" | "baixado" | "cancelado"> {
  try {
    return await compartilharOuBaixar(arquivo);
  } catch (erro) {
    const nome = typeof erro === "object" && erro !== null ? (erro as { name?: unknown }).name : undefined;
    if (nome === "AbortError") return "cancelado";
    // O navegador pode ter perdido o gesto do usuário durante as etapas assíncronas: cai no download do mesmo arquivo.
    if (nome === "NotAllowedError") {
      baixarArquivo(arquivo);
      return "baixado";
    }
    throw erro;
  }
}
