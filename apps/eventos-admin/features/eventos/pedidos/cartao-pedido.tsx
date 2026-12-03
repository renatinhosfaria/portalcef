"use client";

import { useRef, useState } from "react";
import { formatarDataHoraExtenso } from "@essencia/shared/eventos/datas";
import { formatarNumeroIngresso, formatarValorIngresso } from "@essencia/shared/eventos/ingresso";
import type { PedidoAdminResumo } from "@essencia/shared/types";
import { CorrigirContato } from "./corrigir-contato";
import { baixarVoucher, compartilharVoucherPedido } from "./voucher-pedido";

const SEM_DADO = "—";
const AVISO_WHATSAPP = "O PDF foi baixado. Anexe o arquivo na conversa do WhatsApp.";
const ERRO_PDF = "Não foi possível gerar o PDF. Tente de novo.";
const CLASSE_BOTAO = "min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 disabled:opacity-60";

interface CartaoPedidoProps {
  eventId: string;
  pedido: PedidoAdminResumo;
  aoAtualizar: (pedido: PedidoAdminResumo) => void;
}

export function CartaoPedido({ eventId, pedido, aoAtualizar }: CartaoPedidoProps): React.JSX.Element {
  const [preparando, setPreparando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [corrigindo, setCorrigindo] = useState(false);
  // O estado só muda na próxima renderização; a trava síncrona impede dois PDFs num clique duplo.
  const ocupado = useRef(false);

  async function gerar(numero: string | undefined, acao: "baixar" | "compartilhar"): Promise<void> {
    if (ocupado.current) return;
    ocupado.current = true;
    setPreparando(true);
    setAviso(null);
    setErro(null);
    try {
      if (acao === "baixar") {
        await baixarVoucher(eventId, pedido.id, numero);
      } else if ((await compartilharVoucherPedido(eventId, pedido.id, numero)) === "baixado") {
        setAviso(AVISO_WHATSAPP);
      }
    } catch {
      setErro(ERRO_PDF);
    } finally {
      ocupado.current = false;
      setPreparando(false);
    }
  }

  function acoes(numero?: string): React.JSX.Element {
    return (
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={preparando} className={CLASSE_BOTAO} onClick={() => void gerar(numero, "baixar")}>{preparando ? "Preparando…" : "Baixar PDF"}</button>
        <button type="button" disabled={preparando} className={CLASSE_BOTAO} onClick={() => void gerar(numero, "compartilhar")}>{preparando ? "Preparando…" : "Compartilhar"}</button>
      </div>
    );
  }

  return (
    <article aria-label={`Pedido ${pedido.orderNumber}`} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-950">{pedido.orderNumber}</h3>
          <p className="text-sm text-slate-600">Sessão: <span>{formatarDataHoraExtenso(pedido.sessionStartsAt)}</span></p>
          <p className="text-sm text-slate-600">Compra: <span>{pedido.confirmedAt ? formatarDataHoraExtenso(pedido.confirmedAt) : SEM_DADO}</span></p>
        </div>
        <span className="rounded-full bg-[#eaf3e8] px-3 py-1 text-sm font-semibold text-[#245432]">{formatarValorIngresso(pedido.totalCents)}</span>
      </header>
      <dl className="mt-4 grid gap-1 border-t border-slate-100 pt-3 text-sm text-slate-700 sm:grid-cols-3">
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Comprador</dt><dd>{pedido.buyerName ?? SEM_DADO}</dd></div>
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">E-mail</dt><dd>{pedido.buyerEmail ?? SEM_DADO}</dd></div>
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Telefone</dt><dd>{pedido.buyerPhone ?? SEM_DADO}</dd></div>
      </dl>
      <ul className="mt-4 space-y-3 border-t border-slate-100 pt-3">
        {pedido.ingressos.map((ingresso) => (
          <li key={ingresso.numero} className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-700">
            <div className="space-y-0.5">
              <p className="flex items-center gap-2">
                <span className="font-semibold text-slate-900">{formatarNumeroIngresso(ingresso.numero)}</span>
                {ingresso.status === "USADO" && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">Usado</span>}
              </p>
              <p><span>{ingresso.participantName}</span></p>
              <p>Aluna: <span>{ingresso.studentName ?? SEM_DADO}</span></p>
              <p>Lugar: <span>{`${ingresso.rowLabel}${ingresso.seatNumber}`}</span> · <span>{ingresso.ticketTypeName}</span></p>
            </div>
            {acoes(ingresso.numero)}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        {acoes()}
        <button type="button" disabled={corrigindo} className={CLASSE_BOTAO} onClick={() => setCorrigindo(true)}>Corrigir contato</button>
      </div>
      {aviso && <p role="status" className="mt-3 text-sm text-amber-800">{aviso}</p>}
      {erro && <p role="alert" className="mt-3 text-sm text-red-700">{erro}</p>}
      {corrigindo && (
        <div className="mt-4 border-t border-slate-100 pt-4">
          <CorrigirContato
            eventId={eventId}
            pedido={pedido}
            aoSalvar={(atualizado) => { aoAtualizar(atualizado); setCorrigindo(false); }}
            aoCancelar={() => setCorrigindo(false)}
          />
        </div>
      )}
    </article>
  );
}
