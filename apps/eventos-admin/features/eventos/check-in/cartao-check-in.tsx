"use client";

import { useState } from "react";
import { hora } from "@essencia/shared/eventos/datas";
import { formatarNumeroIngresso, formatarValorIngresso } from "@essencia/shared/eventos/ingresso";
import type { CartaoCheckin, MotivoNaoEncontradoCheckin, SituacaoCheckin } from "@essencia/shared/types";
import { formatarSessaoCurta } from "./sessoes-check-in";

const MOTIVO_MIN = 3;
const MOTIVO_MAX = 200;

const TEXTO_NAO_ENCONTRADO: Record<MotivoNaoEncontradoCheckin, string> = {
  QR_INVALIDO: "QR code não reconhecido",
  NUMERO_INEXISTENTE: "Nenhum ingresso com esse número",
  OUTRO_EVENTO: "Este ingresso não é deste evento",
};

const TITULOS: Record<Exclude<SituacaoCheckin, "NAO_ENCONTRADO">, string> = {
  VALIDO: "Ingresso válido",
  JA_UTILIZADO: "Já utilizado",
  OUTRA_SESSAO: "Ingresso de outra sessão",
  CANCELADO: "Ingresso cancelado",
  ESTORNADO: "Pedido estornado",
};

const CORES: Record<SituacaoCheckin, string> = {
  VALIDO: "border-emerald-500 bg-emerald-50 text-emerald-900",
  JA_UTILIZADO: "border-red-500 bg-red-50 text-red-900",
  OUTRA_SESSAO: "border-orange-500 bg-orange-50 text-orange-900",
  CANCELADO: "border-red-500 bg-red-50 text-red-900",
  ESTORNADO: "border-red-500 bg-red-50 text-red-900",
  NAO_ENCONTRADO: "border-slate-400 bg-slate-100 text-slate-900",
};

function tituloDo(cartao: CartaoCheckin): string {
  if (cartao.situacao !== "NAO_ENCONTRADO") return TITULOS[cartao.situacao];
  return cartao.motivoNaoEncontrado ? TEXTO_NAO_ENCONTRADO[cartao.motivoNaoEncontrado] : "Ingresso não encontrado";
}

const BOTAO = "min-h-12 rounded-lg px-4 text-base font-semibold disabled:opacity-50";
const BOTAO_SECUNDARIO = `${BOTAO} border border-slate-400 bg-white text-slate-900`;

export function CartaoCheckIn({
  cartao,
  enviando,
  erro,
  aoConfirmar,
  aoLiberarReentrada,
  aoFechar,
}: {
  cartao: CartaoCheckin;
  enviando: boolean;
  erro: string | null;
  aoConfirmar: () => void;
  aoLiberarReentrada: (motivo: string) => void;
  aoFechar: () => void;
}) {
  const [reentradaAberta, setReentradaAberta] = useState(false);
  const [motivo, setMotivo] = useState("");
  // Outro cartão no mesmo componente não pode herdar o motivo digitado no anterior.
  // Só a troca da referência de `cartao` zera; um novo `erro` com o mesmo cartão mantém o campo.
  const [cartaoAnterior, setCartaoAnterior] = useState(cartao);
  if (cartaoAnterior !== cartao) {
    setCartaoAnterior(cartao);
    setReentradaAberta(false);
    setMotivo("");
  }
  const motivoLimpo = motivo.trim();
  const motivoValido = motivoLimpo.length >= MOTIVO_MIN && motivoLimpo.length <= MOTIVO_MAX;
  const { ingresso, ultimaEntrada, sessaoDoIngresso } = cartao;

  return (
    <section data-situacao={cartao.situacao} className={`space-y-3 rounded-xl border-2 p-4 ${CORES[cartao.situacao]}`}>
      <h2 className="text-2xl font-bold">{tituloDo(cartao)}</h2>

      {cartao.situacao === "JA_UTILIZADO" && ultimaEntrada && (
        <p className="text-base">
          {ultimaEntrada.tipo === "REENTRADA" ? "Reentrada" : "Entrou"} às {hora(new Date(ultimaEntrada.em))}, registrado
          por {ultimaEntrada.porNome}
        </p>
      )}

      {cartao.situacao === "OUTRA_SESSAO" && sessaoDoIngresso && (
        <p className="text-base">Este ingresso é para {formatarSessaoCurta(sessaoDoIngresso.startsAt)}</p>
      )}

      {ingresso && (
        <div className="space-y-1">
          <p className="text-lg font-semibold">{ingresso.participantName}</p>
          {ingresso.studentName && <p className="text-base">{ingresso.studentName}</p>}
          <p className="rounded-lg bg-white/70 px-3 py-2 text-2xl font-bold">
            Fila {ingresso.rowLabel} · Lugar {ingresso.seatNumber}
          </p>
          <p className="text-base">{ingresso.ticketTypeName}</p>
          <p className="font-mono text-base">{formatarNumeroIngresso(ingresso.numero)}</p>
          <p className="text-sm">Pedido {ingresso.orderNumber}</p>
        </div>
      )}

      {cartao.estornoParcialCents != null && cartao.estornoParcialCents > 0 && (
        <p className="rounded-lg border border-amber-400 bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900">
          Este pedido teve estorno de {formatarValorIngresso(cartao.estornoParcialCents)}, confira com a administração
        </p>
      )}

      {reentradaAberta && (
        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="motivo-reentrada">
            Motivo
          </label>
          <input
            id="motivo-reentrada"
            type="text"
            maxLength={MOTIVO_MAX}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className="min-h-12 w-full rounded-lg border border-slate-400 bg-white px-3 text-base text-slate-900"
          />
          <button
            type="button"
            disabled={enviando || !motivoValido}
            onClick={() => aoLiberarReentrada(motivoLimpo)}
            className={`${BOTAO} w-full bg-red-700 text-white`}
          >
            Confirmar reentrada
          </button>
        </div>
      )}

      {erro && (
        <p role="alert" className="text-base font-semibold text-red-800">
          {erro}
        </p>
      )}

      <div className="flex flex-col gap-2">
        {cartao.situacao === "VALIDO" && (
          <>
            <button type="button" disabled={enviando} onClick={aoConfirmar} className={`${BOTAO} bg-emerald-700 text-white`}>
              Confirmar entrada
            </button>
            <button type="button" onClick={aoFechar} className={BOTAO_SECUNDARIO}>
              Cancelar
            </button>
          </>
        )}
        {cartao.situacao === "JA_UTILIZADO" && (
          <>
            {!reentradaAberta && (
              <button type="button" onClick={() => setReentradaAberta(true)} className={`${BOTAO} bg-red-700 text-white`}>
                Liberar reentrada
              </button>
            )}
            <button type="button" onClick={aoFechar} className={BOTAO_SECUNDARIO}>
              Fechar
            </button>
          </>
        )}
        {cartao.situacao !== "VALIDO" && cartao.situacao !== "JA_UTILIZADO" && (
          <button type="button" onClick={aoFechar} className={BOTAO_SECUNDARIO}>
            Fechar
          </button>
        )}
      </div>
    </section>
  );
}
