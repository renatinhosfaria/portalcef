import type { PedidoAdminResumo } from "@essencia/shared/types";

const MIN_DIGITOS_TELEFONE = 4;
const MIN_CARACTERES_CODIGO = 4;

function normalizarTexto(valor: string | null | undefined): string {
  return (valor ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function normalizarCodigo(valor: string | null | undefined): string {
  return (valor ?? "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

/** Só dígitos, sem o código do país (55) quando o número tem 12 dígitos ou mais. */
function normalizarTelefone(valor: string | null | undefined): string {
  const digitos = (valor ?? "").replace(/\D/g, "");
  return digitos.length >= 12 && digitos.startsWith("55") ? digitos.slice(2) : digitos;
}

export function filtrarPedidos(pedidos: PedidoAdminResumo[], busca: string): PedidoAdminResumo[] {
  const texto = normalizarTexto(busca);
  if (!texto) return pedidos;
  const codigo = normalizarCodigo(busca);
  const telefone = normalizarTelefone(busca);
  const buscaTemLetras = /\p{L}/u.test(busca);

  return pedidos.filter((pedido) => {
    const textos = [
      pedido.buyerName,
      pedido.buyerEmail,
      ...pedido.ingressos.flatMap((ingresso) => [ingresso.participantName, ingresso.studentName]),
    ];
    if (textos.some((valor) => normalizarTexto(valor).includes(texto))) return true;

    if (codigo.length >= MIN_CARACTERES_CODIGO && [pedido.orderNumber, ...pedido.ingressos.map((ingresso) => ingresso.numero)].some((valor) => normalizarCodigo(valor).includes(codigo))) {
      return true;
    }

    return !buscaTemLetras && telefone.length >= MIN_DIGITOS_TELEFONE && normalizarTelefone(pedido.buyerPhone).includes(telefone);
  });
}

export function ordenarPedidos(pedidos: PedidoAdminResumo[]): PedidoAdminResumo[] {
  return [...pedidos].sort((a, b) => {
    const nomeA = a.buyerName?.trim() ?? "";
    const nomeB = b.buyerName?.trim() ?? "";
    if (!nomeA !== !nomeB) return nomeA ? -1 : 1;
    return nomeA.localeCompare(nomeB, "pt-BR", { sensitivity: "base" })
      || a.orderNumber.localeCompare(b.orderNumber, "pt-BR");
  });
}
