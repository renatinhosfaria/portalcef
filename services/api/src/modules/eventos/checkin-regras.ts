import type { EventoIngressoStatus, EventoPedidoStatus } from "@essencia/db";
import type { MotivoNaoEncontradoCheckin, SituacaoCheckin } from "@essencia/shared/types";
import { STATUS_PEDIDO_PAGO } from "./relatorios-evento";

/** Status de sessão em que o check-in pode ser feito. */
export const STATUS_SESSAO_CHECKIN = ["PUBLICADA", "ESGOTADA", "ENCERRADA"] as const;

export interface DadosClassificacaoCheckin {
  /** Evento da tela. */
  eventId: string;
  /** Sessão escolhida no topo. */
  sessaoId: string;
  origemBusca: "QR" | "NUMERO";
  /** null: QR inválido ou número inexistente. */
  ingresso: { status: EventoIngressoStatus; sessionId: string } | null;
  pedido: { eventId: string; status: EventoPedidoStatus; totalCents: number } | null;
  /** Soma de estornado_cents dos pagamentos APROVADO do pedido; 0 sem pagamento. */
  estornadoCents: number;
}

export type ResultadoClassificacaoCheckin =
  | { situacao: "NAO_ENCONTRADO"; motivo: MotivoNaoEncontradoCheckin }
  | { situacao: Exclude<SituacaoCheckin, "NAO_ENCONTRADO">; estornoParcialCents?: number };

const STATUS_INGRESSO_INVALIDO: readonly EventoIngressoStatus[] = ["CANCELADO", "REEMITIDO", "REVOGADO"];

/**
 * Decide a situação do ingresso na portaria. As regras são avaliadas em ordem
 * e vale a primeira que bater (veja a spec do check-in, "Regra da situação").
 */
export function classificarIngressoCheckin(dados: DadosClassificacaoCheckin): ResultadoClassificacaoCheckin {
  const { ingresso, pedido, estornadoCents } = dados;

  // 1. Ingresso inexistente ou de outro evento (sem revelar nada do outro evento).
  if (!ingresso || !pedido) {
    return {
      situacao: "NAO_ENCONTRADO",
      motivo: dados.origemBusca === "QR" ? "QR_INVALIDO" : "NUMERO_INEXISTENTE",
    };
  }
  if (pedido.eventId !== dados.eventId) {
    return { situacao: "NAO_ENCONTRADO", motivo: "OUTRO_EVENTO" };
  }

  // 2. Ingresso desfeito ou pedido que não está pago.
  if (
    STATUS_INGRESSO_INVALIDO.includes(ingresso.status) ||
    !(STATUS_PEDIDO_PAGO as readonly string[]).includes(pedido.status)
  ) {
    return { situacao: "CANCELADO" };
  }

  // 3. Pedido totalmente estornado (cortesia, de total zero, nunca entra aqui).
  if (pedido.totalCents > 0 && estornadoCents >= pedido.totalCents) {
    return { situacao: "ESTORNADO" };
  }

  // 4. Ingresso de outra sessão.
  if (ingresso.sessionId !== dados.sessaoId) {
    return { situacao: "OUTRA_SESSAO" };
  }

  const estornoParcial = estornadoCents > 0 && estornadoCents < pedido.totalCents;
  const aviso = estornoParcial ? { estornoParcialCents: estornadoCents } : {};

  // 5. Ingresso já usado.
  if (ingresso.status === "USADO") {
    return { situacao: "JA_UTILIZADO", ...aviso };
  }

  // 6. Ingresso emitido.
  return { situacao: "VALIDO", ...aviso };
}
