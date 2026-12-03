"use client";

import { useState } from "react";
import { corrigirContatoPedidoSchema } from "@essencia/shared/schemas";
import type { PedidoAdminResumo } from "@essencia/shared/types";
import { corrigirContatoPedido } from "./api-pedidos";

interface CorrigirContatoProps {
  eventId: string;
  pedido: PedidoAdminResumo;
  aoSalvar: (atualizado: PedidoAdminResumo) => void;
  aoCancelar: () => void;
}

type CampoContato = "email" | "phone" | "motivo";

const MENSAGENS_VALIDACAO: Record<CampoContato, string> = {
  email: "Informe um e-mail válido.",
  phone: "Informe um telefone válido.",
  motivo: "Informe o motivo da correção.",
};

const CLASSE_CAMPO = "mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm";
const CLASSE_ERRO = "mt-1 text-xs text-red-700";

export function CorrigirContato({ eventId, pedido, aoSalvar, aoCancelar }: CorrigirContatoProps): React.JSX.Element {
  const [email, setEmail] = useState(pedido.buyerEmail ?? "");
  const [telefone, setTelefone] = useState(pedido.buyerPhone ?? "");
  const [motivo, setMotivo] = useState("");
  const [errosCampo, setErrosCampo] = useState<Partial<Record<CampoContato, string>>>({});
  const [erroApi, setErroApi] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(evento: React.FormEvent<HTMLFormElement>): Promise<void> {
    evento.preventDefault();
    setErroApi(null);
    const validacao = corrigirContatoPedidoSchema.safeParse({ email, phone: telefone, motivo });
    if (!validacao.success) {
      const erros: Partial<Record<CampoContato, string>> = {};
      for (const problema of validacao.error.issues) {
        const campo = problema.path[0];
        if (campo === "email" || campo === "phone" || campo === "motivo") erros[campo] = MENSAGENS_VALIDACAO[campo];
      }
      setErrosCampo(erros);
      return;
    }
    setErrosCampo({});
    setEnviando(true);
    try {
      aoSalvar(await corrigirContatoPedido(eventId, pedido.id, validacao.data));
    } catch (reason) {
      setErroApi(reason instanceof Error ? reason.message : "Não foi possível corrigir o contato.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form noValidate onSubmit={(evento) => void enviar(evento)} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div>
        <label className="text-sm font-medium text-slate-700" htmlFor={`contato-email-${pedido.id}`}>E-mail</label>
        <input id={`contato-email-${pedido.id}`} type="email" value={email} onChange={(evento) => setEmail(evento.target.value)} aria-invalid={Boolean(errosCampo.email)} aria-describedby={errosCampo.email ? `contato-email-erro-${pedido.id}` : undefined} className={CLASSE_CAMPO} />
        {errosCampo.email && <p id={`contato-email-erro-${pedido.id}`} role="alert" className={CLASSE_ERRO}>{errosCampo.email}</p>}
      </div>
      <div>
        <label className="text-sm font-medium text-slate-700" htmlFor={`contato-telefone-${pedido.id}`}>Telefone</label>
        <input id={`contato-telefone-${pedido.id}`} type="tel" value={telefone} onChange={(evento) => setTelefone(evento.target.value)} aria-invalid={Boolean(errosCampo.phone)} aria-describedby={errosCampo.phone ? `contato-telefone-erro-${pedido.id}` : undefined} className={CLASSE_CAMPO} />
        {errosCampo.phone && <p id={`contato-telefone-erro-${pedido.id}`} role="alert" className={CLASSE_ERRO}>{errosCampo.phone}</p>}
      </div>
      <div>
        <label className="text-sm font-medium text-slate-700" htmlFor={`contato-motivo-${pedido.id}`}>Motivo</label>
        <input id={`contato-motivo-${pedido.id}`} type="text" value={motivo} onChange={(evento) => setMotivo(evento.target.value)} aria-invalid={Boolean(errosCampo.motivo)} aria-describedby={errosCampo.motivo ? `contato-motivo-erro-${pedido.id}` : undefined} className={CLASSE_CAMPO} />
        {errosCampo.motivo && <p id={`contato-motivo-erro-${pedido.id}`} role="alert" className={CLASSE_ERRO}>{errosCampo.motivo}</p>}
      </div>
      {erroApi && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{erroApi}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={enviando} className="min-h-10 rounded-lg bg-[#3f6f12] px-4 font-semibold text-white disabled:opacity-60">Salvar correção</button>
        <button type="button" onClick={aoCancelar} className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 font-semibold text-slate-700">Cancelar</button>
      </div>
    </form>
  );
}
