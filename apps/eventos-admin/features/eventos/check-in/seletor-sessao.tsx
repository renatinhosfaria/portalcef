"use client";

import type { SessaoCheckin } from "@essencia/shared/types";
import { formatarSessaoCurta } from "./sessoes-check-in";

export function SeletorSessao({ sessoes, aoEscolher }: { sessoes: SessaoCheckin[]; aoEscolher: (sessaoId: string) => void }) {
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-bold text-slate-900">Escolha a sessão</h1>
      <ul className="space-y-2">
        {sessoes.map((sessao) => (
          <li key={sessao.id}>
            <button
              type="button"
              onClick={() => aoEscolher(sessao.id)}
              className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-slate-400 bg-white px-4 py-3 text-left text-base font-semibold text-slate-900"
            >
              <span>{formatarSessaoCurta(sessao.startsAt)}</span>
              <span className="text-sm font-normal text-slate-700">
                Entraram {sessao.entraram} de {sessao.total}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
