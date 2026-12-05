import type { EventoIngressoStatus, EventoPedidoStatus } from "@essencia/db";
import {
  classificarIngressoCheckin,
  type DadosClassificacaoCheckin,
} from "./checkin-regras";

function dados(
  alteracoes: Partial<{
    origemBusca: "QR" | "NUMERO";
    ingressoStatus: EventoIngressoStatus;
    ingressoSessao: string;
    ingresso: DadosClassificacaoCheckin["ingresso"];
    pedidoStatus: EventoPedidoStatus;
    pedidoEvento: string;
    pedido: DadosClassificacaoCheckin["pedido"];
    totalCents: number;
    estornadoCents: number;
  }> = {},
): DadosClassificacaoCheckin {
  const totalCents = alteracoes.totalCents ?? 4500;
  return {
    eventId: "evento-1",
    sessaoId: "sessao-1",
    origemBusca: alteracoes.origemBusca ?? "QR",
    ingresso:
      alteracoes.ingresso !== undefined
        ? alteracoes.ingresso
        : {
            status: alteracoes.ingressoStatus ?? "EMITIDO",
            sessionId: alteracoes.ingressoSessao ?? "sessao-1",
          },
    pedido:
      alteracoes.pedido !== undefined
        ? alteracoes.pedido
        : {
            eventId: alteracoes.pedidoEvento ?? "evento-1",
            status: alteracoes.pedidoStatus ?? "CONFIRMADO",
            totalCents,
          },
    estornadoCents: alteracoes.estornadoCents ?? 0,
  };
}

describe("classificarIngressoCheckin", () => {
  it.each([
    ["QR sem ingresso", dados({ ingresso: null, pedido: null }), { situacao: "NAO_ENCONTRADO", motivo: "QR_INVALIDO" }],
    [
      "número sem ingresso",
      dados({ ingresso: null, pedido: null, origemBusca: "NUMERO" }),
      { situacao: "NAO_ENCONTRADO", motivo: "NUMERO_INEXISTENTE" },
    ],
    ["pedido de outro evento", dados({ pedidoEvento: "evento-2" }), { situacao: "NAO_ENCONTRADO", motivo: "OUTRO_EVENTO" }],
    ["ingresso CANCELADO", dados({ ingressoStatus: "CANCELADO" }), { situacao: "CANCELADO" }],
    ["ingresso REEMITIDO", dados({ ingressoStatus: "REEMITIDO" }), { situacao: "CANCELADO" }],
    ["ingresso REVOGADO", dados({ ingressoStatus: "REVOGADO" }), { situacao: "CANCELADO" }],
    ["pedido REEMBOLSADO", dados({ pedidoStatus: "REEMBOLSADO" }), { situacao: "CANCELADO" }],
    ["pedido EXPIRADO", dados({ pedidoStatus: "EXPIRADO" }), { situacao: "CANCELADO" }],
    ["estorno total", dados({ estornadoCents: 4500 }), { situacao: "ESTORNADO" }],
    ["outra sessão", dados({ ingressoSessao: "sessao-2" }), { situacao: "OUTRA_SESSAO" }],
    ["ingresso USADO", dados({ ingressoStatus: "USADO" }), { situacao: "JA_UTILIZADO" }],
    ["ingresso EMITIDO", dados(), { situacao: "VALIDO" }],
    [
      "precedência: cancelado de outra sessão",
      dados({ ingressoStatus: "CANCELADO", ingressoSessao: "sessao-2" }),
      { situacao: "CANCELADO" },
    ],
    ["precedência: estornado e usado", dados({ ingressoStatus: "USADO", estornadoCents: 4500 }), { situacao: "ESTORNADO" }],
    [
      "estorno parcial em ingresso válido",
      dados({ estornadoCents: 1000 }),
      { situacao: "VALIDO", estornoParcialCents: 1000 },
    ],
    [
      "estorno parcial em ingresso já utilizado",
      dados({ ingressoStatus: "USADO", estornadoCents: 1000 }),
      { situacao: "JA_UTILIZADO", estornoParcialCents: 1000 },
    ],
    ["cortesia nunca é estornada", dados({ totalCents: 0, estornadoCents: 0 }), { situacao: "VALIDO" }],
  ])("%s", (_nome, entrada, esperado) => {
    expect(classificarIngressoCheckin(entrada)).toEqual(esperado);
  });

  it("cortesia não traz estornoParcialCents", () => {
    const resultado = classificarIngressoCheckin(dados({ totalCents: 0 }));
    expect(resultado).not.toHaveProperty("estornoParcialCents");
  });

  it("pedido nulo com ingresso presente vira NAO_ENCONTRADO pelo motivo da busca", () => {
    expect(classificarIngressoCheckin(dados({ pedido: null, origemBusca: "NUMERO" }))).toEqual({
      situacao: "NAO_ENCONTRADO",
      motivo: "NUMERO_INEXISTENTE",
    });
  });
});
