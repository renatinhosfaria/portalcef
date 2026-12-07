"use client";

import { useState } from "react";
import { hora } from "@essencia/shared/eventos/datas";
import { formatarNumeroIngresso } from "@essencia/shared/eventos/ingresso";
import type { EntradaCheckinResumo } from "@essencia/shared/types";

const BOTAO = "min-h-12 rounded-lg px-4 text-base font-semibold disabled:opacity-50";

export function UltimasEntradas({
  titulo,
  entradas,
  aoDesfazer,
}: {
  titulo: string;
  entradas: EntradaCheckinResumo[];
  aoDesfazer: (entrada: EntradaCheckinResumo) => Promise<void>;
}) {
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);
  const [desfazendoId, setDesfazendoId] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ id: string; mensagem: string } | null>(null);

  async function desfazer(entrada: EntradaCheckinResumo) {
    setDesfazendoId(entrada.id);
    setAviso(null);
    try {
      await aoDesfazer(entrada);
    } catch (erro) {
      setAviso({ id: entrada.id, mensagem: erro instanceof Error ? erro.message : "Não foi possível desfazer." });
    } finally {
      setDesfazendoId(null);
      setConfirmandoId(null);
    }
  }

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold text-slate-900">{titulo}</h2>
      {entradas.length === 0 && <p className="text-sm text-slate-600">Nenhuma entrada registrada por você nesta sessão.</p>}
      <ul className="space-y-2">
        {entradas.map((entrada) => {
          const lugar = `${entrada.rowLabel}${entrada.seatNumber}`;
          return (
            <li key={entrada.id} className="space-y-2 rounded-lg border border-slate-300 bg-white p-3 text-slate-900">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{hora(new Date(entrada.em))}</span>
                <span className="font-mono text-sm">{formatarNumeroIngresso(entrada.numero)}</span>
                <span>{entrada.participantName}</span>
                <span className="font-semibold">{lugar}</span>
                {entrada.tipo === "REENTRADA" && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">reentrada</span>
                )}
              </div>
              {aviso?.id === entrada.id && (
                <p role="alert" className="rounded-lg border border-amber-400 bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900">
                  {aviso.mensagem}
                </p>
              )}
              {confirmandoId === entrada.id ? (
                <div className="space-y-2">
                  <p className="text-base font-medium">
                    Desfazer a entrada de {entrada.participantName}, {lugar}?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={desfazendoId !== null}
                      onClick={() => void desfazer(entrada)}
                      className={`${BOTAO} flex-1 bg-red-700 text-white`}
                    >
                      Sim, desfazer
                    </button>
                    <button
                      type="button"
                      disabled={desfazendoId !== null}
                      onClick={() => setConfirmandoId(null)}
                      className={`${BOTAO} flex-1 border border-slate-400 bg-white text-slate-900`}
                    >
                      Não
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAviso(null);
                    setConfirmandoId(entrada.id);
                  }}
                  className={`${BOTAO} border border-slate-400 bg-white text-slate-900`}
                >
                  Desfazer
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
