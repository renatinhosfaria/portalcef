"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LinkPortaria } from "@essencia/shared/types";
import { ErroApiMapa } from "../conferencia/api-mapas";
import { desativarLinkPortaria, enderecoLinkPortaria, gerarLinkPortaria, obterLinkPortaria } from "./api-link-portaria";
import { formatarSessaoCurta } from "./sessoes-check-in";

const BOTAO = "min-h-12 rounded-lg px-4 text-base font-semibold disabled:opacity-50";
const BOTAO_PRIMARIO = `${BOTAO} bg-slate-900 text-white`;
const BOTAO_SECUNDARIO = `${BOTAO} border border-slate-400 bg-white text-slate-900`;

type Estado = { tipo: "carregando" } | { tipo: "erro" } | { tipo: "pronto"; link: LinkPortaria | null };
type Confirmacao = "gerar" | "desativar" | null;

/** Sessão vencida: recarregar leva ao login; tentar de novo nunca resolveria. */
function sessaoVencida(erro: unknown): boolean {
  if (!(erro instanceof ErroApiMapa) || erro.code !== "UNAUTHORIZED") return false;
  window.location.reload();
  return true;
}

export function QuadroLinkPortaria({ eventId, aoFechar }: { eventId: string; aoFechar: () => void }) {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [confirmando, setConfirmando] = useState<Confirmacao>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [copia, setCopia] = useState<"copiado" | "manual" | null>(null);
  const campoRef = useRef<HTMLInputElement>(null);

  const carregar = useCallback(async () => {
    setEstado({ tipo: "carregando" });
    try {
      const resposta = await obterLinkPortaria(eventId);
      setEstado({ tipo: "pronto", link: resposta.link });
    } catch (erro) {
      if (sessaoVencida(erro)) return;
      setEstado({ tipo: "erro" });
    }
  }, [eventId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function executar(acao: (id: string) => Promise<{ link: LinkPortaria | null }>) {
    setOcupado(true);
    setAviso(null);
    setCopia(null);
    try {
      const resposta = await acao(eventId);
      setEstado({ tipo: "pronto", link: resposta.link });
    } catch (erro) {
      if (sessaoVencida(erro)) return;
      setAviso(erro instanceof Error ? erro.message : "Não foi possível concluir. Tente de novo.");
    } finally {
      setOcupado(false);
      setConfirmando(null);
    }
  }

  async function copiar(endereco: string) {
    setAviso(null);
    try {
      await navigator.clipboard.writeText(endereco);
      setCopia("copiado");
    } catch {
      selecionarParaCopiar(endereco);
    }
  }

  // O Safari do iOS costuma ignorar select() em input: setSelectionRange cobre esse caso.
  function selecionarParaCopiar(endereco: string) {
    campoRef.current?.focus();
    campoRef.current?.select();
    campoRef.current?.setSelectionRange(0, endereco.length);
    setCopia("manual");
  }

  async function compartilhar(endereco: string) {
    try {
      await navigator.share({ url: endereco });
    } catch (erro) {
      // Quem cancela a folha de compartilhamento não precisa de aviso; qualquer outro erro cai na cópia à mão.
      if (erro instanceof Error && erro.name === "AbortError") return;
      selecionarParaCopiar(endereco);
    }
  }

  const link = estado.tipo === "pronto" ? estado.link : null;
  const endereco = link ? enderecoLinkPortaria(link.codigo, window.location.origin) : "";
  const podeCompartilhar = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <section role="dialog" aria-label="Link da portaria" className="space-y-3 rounded-lg border border-slate-300 bg-white p-4 text-slate-900">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Link da portaria</h2>
        <button type="button" onClick={aoFechar} className={BOTAO_SECUNDARIO}>
          Fechar
        </button>
      </div>

      {estado.tipo === "carregando" && <p className="text-base">Carregando…</p>}

      {estado.tipo === "erro" && (
        <div className="space-y-2">
          <p className="text-base">Não foi possível carregar o link. Tente de novo.</p>
          <button type="button" onClick={() => void carregar()} className={BOTAO_PRIMARIO}>
            Tentar de novo
          </button>
        </div>
      )}

      {estado.tipo === "pronto" && (
        <div className="space-y-3">
          {aviso && (
            <p role="alert" className="rounded-lg border border-amber-400 bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900">
              {aviso}
            </p>
          )}

          {!link && (
            <div className="space-y-2">
              <p className="text-base">Nenhum link ativo.</p>
              <button type="button" disabled={ocupado} onClick={() => void executar(gerarLinkPortaria)} className={BOTAO_PRIMARIO}>
                Gerar link
              </button>
            </div>
          )}

          {link && (
            <div className="space-y-3">
              {link.vencido ? (
                <p className="text-base font-medium text-red-800">
                  Este link venceu em {link.validoAte ? formatarSessaoCurta(link.validoAte) : ""}
                </p>
              ) : (
                <>
                  <input
                    ref={campoRef}
                    readOnly
                    value={endereco}
                    aria-label="Endereço do link"
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-h-12 w-full rounded-lg border border-slate-400 bg-slate-50 px-3 font-mono text-sm"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void copiar(endereco)} className={BOTAO_PRIMARIO}>
                      Copiar link
                    </button>
                    {podeCompartilhar && (
                      <button type="button" onClick={() => void compartilhar(endereco)} className={BOTAO_SECUNDARIO}>
                        Compartilhar
                      </button>
                    )}
                  </div>
                  {copia === "copiado" && <p className="text-sm font-medium text-green-800">Link copiado</p>}
                  {copia === "manual" && <p className="text-sm font-medium text-amber-900">Copie o link selecionado.</p>}
                  <p className="text-sm text-slate-700">
                    {link.validoAte ? `Vale até ${formatarSessaoCurta(link.validoAte)}` : "Vale enquanto o evento tiver sessões"}
                  </p>
                </>
              )}
              <p className="text-sm text-slate-700">
                Gerado por {link.criadoPorNome} em {formatarSessaoCurta(link.criadoEm)}
              </p>

              {confirmando ? (
                <div className="space-y-2">
                  <p className="text-base font-medium">
                    {confirmando === "gerar"
                      ? "Quem estiver usando o link atual vai parar de conseguir fazer check-in. Gerar novo link?"
                      : "Quem estiver usando o link vai parar de conseguir fazer check-in. Desativar?"}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => void executar(confirmando === "gerar" ? gerarLinkPortaria : desativarLinkPortaria)}
                      className={`${BOTAO} flex-1 bg-red-700 text-white`}
                    >
                      {confirmando === "gerar" ? "Sim, gerar novo" : "Sim, desativar"}
                    </button>
                    <button type="button" disabled={ocupado} onClick={() => setConfirmando(null)} className={`${BOTAO_SECUNDARIO} flex-1`}>
                      Não
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAviso(null);
                      setConfirmando("gerar");
                    }}
                    className={BOTAO_SECUNDARIO}
                  >
                    Gerar novo link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAviso(null);
                      setConfirmando("desativar");
                    }}
                    className={BOTAO_SECUNDARIO}
                  >
                    Desativar link
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
