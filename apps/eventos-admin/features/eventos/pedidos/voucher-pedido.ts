import type { IngressoPublico } from "@essencia/shared/types";
import { baixarArquivo, compartilharOuBaixar, gerarPdfIngressos, nomeArquivoIngresso } from "@essencia/components/eventos/pdf-ingresso";
import { carregarArteAdmin } from "../cortesias/baixar-voucher";
import { obterVoucherPedido } from "./api-pedidos";

/** Busca o voucher e gera o PDF do pedido inteiro ou só do ingresso indicado. */
async function prepararArquivo(eventId: string, orderId: string, numero?: string): Promise<File> {
  const pedido = await obterVoucherPedido(eventId, orderId);
  let ingressos: IngressoPublico[] = pedido.tickets;
  let ingresso: IngressoPublico | undefined;
  if (numero !== undefined) {
    ingresso = pedido.tickets.find((item) => item.numero === numero);
    if (!ingresso) throw new Error("Ingresso não encontrado no pedido");
    ingressos = [ingresso];
  }
  const blob = await gerarPdfIngressos(pedido, ingressos, { carregarArte: carregarArteAdmin, variante: "INGRESSO" });
  return new File([blob], nomeArquivoIngresso(pedido, ingresso), { type: "application/pdf" });
}

export async function baixarVoucher(eventId: string, orderId: string, numero?: string): Promise<void> {
  baixarArquivo(await prepararArquivo(eventId, orderId, numero));
}

export async function compartilharVoucherPedido(eventId: string, orderId: string, numero?: string): Promise<"compartilhado" | "baixado" | "cancelado"> {
  const arquivo = await prepararArquivo(eventId, orderId, numero);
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
