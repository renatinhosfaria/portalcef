"use client";

import { useEffect, useRef, useState } from "react";
import { baixarArquivo } from "@essencia/components/eventos/pdf-ingresso";
import { compartilharArquivo } from "../compartilhar-arquivo";
// A biblioteca de PDF só é carregada dentro de gerarPdfRelatorio, no clique: nunca importe o documento aqui.
import { gerarPdfRelatorio } from "./gerar-pdf-relatorio";
import type { BlocoRelatorio, VisaoRelatorio } from "./visao-relatorio";

type Carga = { situacao: "carregando" } | { situacao: "erro"; mensagem: string } | { situacao: "pronto"; visao: VisaoRelatorio };
type Acao = "baixar" | "compartilhar";

const botao = "min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 disabled:opacity-60";

function mensagemDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : "";
}

function Bloco({ bloco }: { bloco: BlocoRelatorio }): React.JSX.Element {
  if (bloco.linhas.length === 0) {
    return (
      <section>
        <h3 className="text-sm font-semibold text-slate-900">{bloco.titulo}</h3>
        <p className="mt-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">{bloco.vazio}</p>
      </section>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <caption className="p-3 text-left text-sm font-semibold text-slate-900">{bloco.titulo}</caption>
        <thead>
          <tr className="border-y border-slate-200 bg-slate-50 text-left text-slate-600">
            {bloco.colunas.map((coluna) => <th key={coluna} scope="col" className="px-3 py-2 font-medium">{coluna}</th>)}
          </tr>
        </thead>
        <tbody>
          {bloco.linhas.map((linha, i) => (
            <tr key={i} className="border-b border-slate-100">
              {linha.map((celula, j) => <td key={j} className="px-3 py-2">{celula}</td>)}
            </tr>
          ))}
        </tbody>
        {bloco.total ? (
          <tfoot>
            <tr className="font-semibold">
              {bloco.total.map((celula, j) => <td key={j} className="px-3 py-2">{celula}</td>)}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

export function AbaRelatorio({ carregar }: { carregar: () => Promise<VisaoRelatorio> }): React.JSX.Element {
  const [carga, setCarga] = useState<Carga>({ situacao: "carregando" });
  // Mudar o número força um novo carregamento (botão "Tentar de novo").
  const [tentativa, setTentativa] = useState(0);
  const [ocupado, setOcupado] = useState<Acao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erroPdf, setErroPdf] = useState(false);
  const emAndamento = useRef(false);
  const carregarRef = useRef(carregar);
  carregarRef.current = carregar;

  useEffect(() => {
    let ativo = true;
    setCarga({ situacao: "carregando" });
    carregarRef.current().then(
      (visao) => { if (ativo) setCarga({ situacao: "pronto", visao }); },
      (erro: unknown) => { if (ativo) setCarga({ situacao: "erro", mensagem: mensagemDoErro(erro) }); },
    );
    return () => { ativo = false; };
  }, [tentativa]);

  async function gerar(acao: Acao, visao: VisaoRelatorio): Promise<void> {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setOcupado(acao);
    setAviso(null);
    setErroPdf(false);
    try {
      const arquivo = await gerarPdfRelatorio(visao);
      if (acao === "baixar") {
        baixarArquivo(arquivo);
      } else if ((await compartilharArquivo(arquivo)) === "baixado") {
        setAviso("O PDF foi baixado. Anexe o arquivo na conversa do WhatsApp.");
      }
    } catch {
      setErroPdf(true);
    } finally {
      emAndamento.current = false;
      setOcupado(null);
    }
  }

  if (carga.situacao === "carregando") return <p role="status">Carregando relatório…</p>;
  if (carga.situacao === "erro") {
    return (
      <div role="alert" className="space-y-3">
        <p>Não foi possível carregar o relatório.</p>
        {carga.mensagem ? <p className="text-sm text-slate-600">{carga.mensagem}</p> : null}
        <button type="button" onClick={() => setTentativa((n) => n + 1)} className={botao}>Tentar de novo</button>
      </div>
    );
  }

  const { visao } = carga;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={ocupado !== null} onClick={() => void gerar("baixar", visao)} className={botao}>
          {ocupado === "baixar" ? "Gerando…" : "Baixar PDF"}
        </button>
        <button type="button" disabled={ocupado !== null} onClick={() => void gerar("compartilhar", visao)} className={botao}>
          {ocupado === "compartilhar" ? "Gerando…" : "Compartilhar"}
        </button>
        <p className="text-xs text-slate-500">Gerado em {visao.geradoEm}</p>
      </div>
      {aviso ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{aviso}</p> : null}
      {erroPdf ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">Não foi possível gerar o PDF. Tente de novo.</p> : null}

      {visao.avisos.length > 0 ? (
        <ul aria-label="Avisos" className="space-y-2">
          {visao.avisos.map((texto) => <li key={texto} className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{texto}</li>)}
        </ul>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {visao.cartoes.map((cartao) => (
          <div key={cartao.rotulo} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">{cartao.rotulo}</p>
            <p className="mt-1 text-xl font-semibold text-slate-950">{cartao.valor}</p>
            {cartao.detalhe ? <span className="mt-2 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">{cartao.detalhe}</span> : null}
          </div>
        ))}
      </div>

      {visao.blocos.map((bloco) => <Bloco key={bloco.titulo} bloco={bloco} />)}
    </div>
  );
}
