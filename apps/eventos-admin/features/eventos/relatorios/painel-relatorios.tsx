"use client";

import { useState } from "react";
import { AbaRelatorio } from "./aba-relatorio";
import { obterRelatorioFinanceiro, obterRelatorioVendas } from "./api-relatorios";
import { visaoFinanceiro, visaoVendas } from "./visao-relatorio";

type Aba = "vendas" | "financeiro";

const ABAS: Array<{ chave: Aba; rotulo: string }> = [
  { chave: "vendas", rotulo: "Vendas" },
  { chave: "financeiro", rotulo: "Financeiro" },
];

export function PainelRelatorios({ eventId }: { eventId: string }): React.JSX.Element {
  const [ativa, setAtiva] = useState<Aba>("vendas");
  // Uma aba só é montada (e busca o relatório) quando é aberta; depois fica montada, só escondida.
  const [abertas, setAbertas] = useState<Aba[]>(["vendas"]);

  function abrir(aba: Aba): void {
    setAtiva(aba);
    setAbertas((atuais) => (atuais.includes(aba) ? atuais : [...atuais, aba]));
  }

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-950">Relatórios</h1>
      </header>
      <div role="tablist" aria-label="Relatórios" className="flex gap-2">
        {ABAS.map(({ chave, rotulo }) => (
          <button
            key={chave}
            type="button"
            role="tab"
            id={`aba-relatorio-${chave}`}
            aria-selected={ativa === chave}
            aria-controls={`painel-relatorio-${chave}`}
            onClick={() => abrir(chave)}
            className={`min-h-10 rounded-lg border px-4 text-sm font-semibold ${ativa === chave ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700"}`}
          >
            {rotulo}
          </button>
        ))}
      </div>
      {ABAS.filter(({ chave }) => abertas.includes(chave)).map(({ chave }) => (
        <div key={chave} role="tabpanel" id={`painel-relatorio-${chave}`} aria-labelledby={`aba-relatorio-${chave}`} hidden={ativa !== chave}>
          <AbaRelatorio
            carregar={chave === "vendas"
              ? () => obterRelatorioVendas(eventId).then(visaoVendas)
              : () => obterRelatorioFinanceiro(eventId).then(visaoFinanceiro)}
          />
        </div>
      ))}
    </section>
  );
}
