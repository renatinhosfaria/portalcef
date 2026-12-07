"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { normalizarNumeroIngresso } from "@essencia/shared/eventos/ingresso";
import type { CartaoCheckin, ContagemCheckin, EntradaCheckinResumo, RespostaEntradaCheckin, SessaoCheckin } from "@essencia/shared/types";
import { classificarErroCheckin } from "./api-check-in";
import { desbloquearAudio, tocarBipe } from "./bipe";
import { CartaoCheckIn } from "./cartao-check-in";
import type { ClienteCheckin } from "./cliente-check-in";
import { criarFiltroLeitura } from "./filtro-leitura";
import { LeitorQr } from "./leitor-qr";
import { QuadroLinkPortaria } from "./quadro-link-portaria";
import { SeletorSessao } from "./seletor-sessao";
import { escolherSessaoInicial, formatarSessaoCurta } from "./sessoes-check-in";
import { UltimasEntradas } from "./ultimas-entradas";

const DURACAO_SUCESSO_MS = 1500;
const MSG_SEM_ACESSO = "Você não tem acesso ao check-in deste evento.";
const MSG_DESFAZER_FALHOU = "Não foi possível desfazer. Tente de novo.";
const MSG_NUMERO_INVALIDO = "Número inválido: são 8 letras e números";

type CartaoAberto = { cartao: CartaoCheckin; codigo: string | null };

const semAssinatura = () => () => undefined;

/** Falso no servidor e durante a hidratação; verdadeiro no navegador depois disso. */
function useNoNavegador(): boolean {
  return useSyncExternalStore(
    semAssinatura,
    () => true,
    () => false,
  );
}

export type PropsTelaCheckIn =
  | { modo: "PAINEL"; cliente: ClienteCheckin; eventId: string }
  | { modo: "PORTARIA"; cliente: ClienteCheckin; onLinkEncerrado: () => void };

export function TelaCheckIn(props: PropsTelaCheckIn) {
  const { cliente } = props;
  const noPainel = props.modo === "PAINEL";
  // O aviso de link encerrado sempre usa a função mais recente, sem entrar nas dependências dos callbacks.
  const onLinkEncerradoRef = useRef<(() => void) | null>(null);
  onLinkEncerradoRef.current = props.modo === "PORTARIA" ? props.onLinkEncerrado : null;
  const [nomeEvento, setNomeEvento] = useState<string | null>(null);
  const [quadroAberto, setQuadroAberto] = useState(false);
  const [sessoes, setSessoes] = useState<SessaoCheckin[] | null>(null);
  const [sessaoId, setSessaoId] = useState<string | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [semAcesso, setSemAcesso] = useState(false);
  const [entradas, setEntradas] = useState<EntradaCheckinResumo[]>([]);
  const [aberto, setAberto] = useState<CartaoAberto | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [consultando, setConsultando] = useState(false);
  const [sucesso, setSucesso] = useState(false);
  const [erroCartao, setErroCartao] = useState<string | null>(null);
  const [erroNumero, setErroNumero] = useState<string | null>(null);
  const [numero, setNumero] = useState("");
  const noNavegador = useNoNavegador();

  const filtroRef = useRef(criarFiltroLeitura());
  const abertoRef = useRef<CartaoAberto | null>(null);
  const ocupadoRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const montadoRef = useRef(true);
  // Sessão aberta agora (null no seletor): resultados de outra sessão são descartados.
  const sessaoRef = useRef<string | null>(null);
  // Operação do cartão em curso (consulta ou envio). Cada uma guarda o número com que começou e só
  // mexe na tela se ele ainda for o atual; trocar de sessão, Fechar e Cancelar passam o número adiante.
  const operacaoRef = useRef(0);
  // Recarga da lista: a última chamada vence, para duas respostas fora de ordem não se sobreporem.
  const listaRef = useRef(0);

  useEffect(() => {
    montadoRef.current = true;
    return () => {
      montadoRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function escolherSessao(id: string | null) {
    sessaoRef.current = id;
    setSessaoId(id);
  }

  function abrirCartao(novo: CartaoAberto | null) {
    abertoRef.current = novo;
    setAberto(novo);
  }

  /** Falhas de recarga não aparecem na tela; só login e link encerrado têm efeito. */
  function tratarErroSilencioso(erro: unknown) {
    const tipo = classificarErroCheckin(erro).tipo;
    if (tipo === "LOGIN") window.location.reload();
    else if (tipo === "LINK_ENCERRADO") onLinkEncerradoRef.current?.();
  }

  const carregarSessoes = useCallback(
    async (escolher: boolean) => {
      setErroCarga(null);
      try {
        const resposta = await cliente.listarSessoes();
        if (!montadoRef.current) return;
        setNomeEvento(resposta.evento.nome);
        setSessoes(resposta.sessoes);
        if (escolher) escolherSessao(escolherSessaoInicial(resposta.sessoes, new Date()));
      } catch (erro) {
        if (!montadoRef.current) return;
        const classe = classificarErroCheckin(erro);
        if (classe.tipo === "LOGIN") window.location.reload();
        else if (classe.tipo === "LINK_ENCERRADO") onLinkEncerradoRef.current?.();
        else if (classe.tipo === "SEM_ACESSO") setSemAcesso(true);
        else setErroCarga(classe.tipo === "MENSAGEM" ? classe.mensagem : "Não foi possível carregar as sessões.");
      }
    },
    [cliente],
  );

  useEffect(() => {
    void carregarSessoes(true);
  }, [carregarSessoes]);

  const recarregarEntradas = useCallback(
    async (sessao: string) => {
      const pedido = ++listaRef.current;
      try {
        const lista = await cliente.ultimasEntradas(sessao);
        if (montadoRef.current && listaRef.current === pedido && sessaoRef.current === sessao) setEntradas(lista);
      } catch (erro) {
        tratarErroSilencioso(erro);
      }
    },
    [cliente],
  );

  useEffect(() => {
    setEntradas([]);
    if (sessaoId) void recarregarEntradas(sessaoId);
  }, [sessaoId, recarregarEntradas]);

  function atualizarContagem(sessao: string, contagem: ContagemCheckin) {
    setSessoes((atuais) => atuais?.map((s) => (s.id === sessao ? { ...s, ...contagem } : s)) ?? atuais);
  }

  /** Busca de novo só a contagem da sessão, sem mexer no resto da tela; a falha é ignorada (menos a de login). */
  async function recarregarContagem(sessao: string) {
    try {
      const resposta = await cliente.listarSessoes();
      const atualizada = resposta.sessoes.find((s) => s.id === sessao);
      if (montadoRef.current && atualizada) atualizarContagem(sessao, { entraram: atualizada.entraram, total: atualizada.total });
    } catch (erro) {
      tratarErroSilencioso(erro);
    }
  }

  /** Abandona a operação do cartão em curso: a resposta dela, quando chegar, não mexe na tela, e as travas são soltas. */
  function abandonarOperacao() {
    operacaoRef.current += 1;
    ocupadoRef.current = false;
    setConsultando(false);
    setEnviando(false);
  }

  function voltarAoSeletor() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    abandonarOperacao();
    abrirCartao(null);
    setSucesso(false);
    setErroCartao(null);
    setErroNumero(null);
    escolherSessao(null);
    void carregarSessoes(false);
  }

  /** Trata os erros que não dependem do contexto; devolve a mensagem quando ela deve aparecer na tela. */
  function tratarErro(erro: unknown): string | null {
    const classe = classificarErroCheckin(erro);
    if (classe.tipo === "LOGIN") window.location.reload();
    else if (classe.tipo === "LINK_ENCERRADO") onLinkEncerradoRef.current?.();
    else if (classe.tipo === "SEM_ACESSO") setSemAcesso(true);
    else if (classe.tipo === "SESSAO_INDISPONIVEL") voltarAoSeletor();
    else if (classe.tipo === "MENSAGEM") return classe.mensagem;
    return null;
  }

  /** Começa uma operação do cartão e devolve quem diz se ela ainda vale. */
  function iniciarOperacao(sessao: string): () => boolean {
    const operacao = ++operacaoRef.current;
    return () => montadoRef.current && operacaoRef.current === operacao && sessaoRef.current === sessao;
  }

  async function consultar(sessao: string, entrada: { qr: string } | { numero: string }) {
    const vigente = iniciarOperacao(sessao);
    ocupadoRef.current = true;
    setConsultando(true);
    try {
      const cartao = await cliente.consultar({ sessaoId: sessao, ...entrada });
      if (!vigente()) return;
      setErroNumero(null);
      setErroCartao(null);
      if ("numero" in entrada) setNumero("");
      abrirCartao({ cartao, codigo: "qr" in entrada ? entrada.qr : null });
      if (cartao.situacao !== "VALIDO") tocarBipe("erro");
    } catch (erro) {
      if (!vigente()) return;
      const mensagem = tratarErro(erro);
      if (mensagem) {
        if (abertoRef.current) {
          setErroCartao(mensagem);
        } else {
          setErroNumero(mensagem);
          // O mesmo QR, parado na frente da câmera, não volta a ser consultado várias vezes por segundo.
          if ("qr" in entrada) filtroRef.current.marcar(entrada.qr, Date.now());
        }
      }
    } finally {
      // Operação abandonada: quem a abandonou já soltou as travas (e outra operação pode ter começado).
      if (vigente()) {
        ocupadoRef.current = false;
        setConsultando(false);
      }
    }
  }

  function aoLer(codigo: string) {
    if (!sessaoId || ocupadoRef.current || abertoRef.current) return;
    if (!filtroRef.current.aceitar(codigo, Date.now())) return;
    void consultar(sessaoId, { qr: codigo });
  }

  function enviarNumero(evento: React.FormEvent) {
    evento.preventDefault();
    desbloquearAudio();
    if (!sessaoId || ocupadoRef.current || consultando || enviando || sucesso) return;
    const normalizado = normalizarNumeroIngresso(numero);
    if (!normalizado) {
      setErroNumero(MSG_NUMERO_INVALIDO);
      return;
    }
    void consultar(sessaoId, { numero: normalizado });
  }

  function fecharCartao() {
    const atual = abertoRef.current;
    if (atual?.codigo) filtroRef.current.marcar(atual.codigo, Date.now());
    abrirCartao(null);
    setErroCartao(null);
  }

  /** Fechar e Cancelar: com um envio pendente, a tela fica livre na hora e a resposta dele é descartada. */
  function fecharPeloBotao() {
    abandonarOperacao();
    fecharCartao();
  }

  async function enviar(chamar: (sessao: string, ingressoId: string) => Promise<RespostaEntradaCheckin>) {
    const atual = abertoRef.current;
    const ingressoId = atual?.cartao.ingresso?.id;
    const sessao = sessaoId;
    if (!sessao || !atual || !ingressoId || ocupadoRef.current) return;
    const vigente = iniciarOperacao(sessao);
    ocupadoRef.current = true;
    setEnviando(true);
    setErroCartao(null);
    try {
      const resposta = await chamar(sessao, ingressoId);
      if (!montadoRef.current) return;
      const valeParaOCartao = vigente();
      if (valeParaOCartao) {
        tocarBipe("sucesso");
        setSucesso(true);
      }
      // A entrada foi gravada: mesmo com a operação abandonada, a lista e a contagem da sessão mostram isso.
      if (sessaoRef.current === sessao) {
        atualizarContagem(sessao, resposta.contagem);
        void recarregarEntradas(sessao);
      }
      if (!valeParaOCartao) return;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setSucesso(false);
        fecharCartao();
      }, DURACAO_SUCESSO_MS);
    } catch (erro) {
      if (!vigente()) return;
      const classe = classificarErroCheckin(erro);
      if (classe.tipo === "CONFLITO") {
        abrirCartao({ cartao: classe.cartao, codigo: atual.codigo });
        tocarBipe("erro");
        // Depois de um "Sem conexão" num envio que o servidor gravou, a entrada aparece na lista e na contagem.
        void recarregarEntradas(sessao);
        void recarregarContagem(sessao);
      } else {
        const mensagem = tratarErro(erro);
        if (mensagem) setErroCartao(mensagem);
      }
    } finally {
      if (vigente()) {
        ocupadoRef.current = false;
        setEnviando(false);
      }
    }
  }

  async function desfazer(entrada: EntradaCheckinResumo) {
    const sessao = sessaoId;
    if (!sessao) return;
    try {
      const { contagem } = await cliente.desfazer(entrada.id);
      if (!montadoRef.current || sessaoRef.current !== sessao) return;
      atualizarContagem(sessao, contagem);
      await recarregarEntradas(sessao);
    } catch (erro) {
      if (!montadoRef.current || sessaoRef.current !== sessao) return;
      const classe = classificarErroCheckin(erro);
      switch (classe.tipo) {
        case "LOGIN":
          window.location.reload();
          return;
        case "LINK_ENCERRADO":
          onLinkEncerradoRef.current?.();
          return;
        case "SESSAO_INDISPONIVEL":
          voltarAoSeletor();
          return;
        case "SEM_ACESSO":
          throw new Error(MSG_SEM_ACESSO);
        case "MENSAGEM":
          throw new Error(classe.mensagem);
        default:
          throw new Error(MSG_DESFAZER_FALHOU);
      }
    }
  }

  const sessao = sessoes?.find((s) => s.id === sessaoId) ?? null;

  function corpo() {
    if (semAcesso) return <p className="text-base font-semibold text-red-800">{MSG_SEM_ACESSO}</p>;
    if (erroCarga) {
      return (
        <div className="space-y-3">
          <p role="alert" className="text-base font-semibold text-red-800">
            {erroCarga}
          </p>
          <button
            type="button"
            onClick={() => void carregarSessoes(true)}
            className="min-h-12 rounded-lg bg-slate-900 px-4 text-base font-semibold text-white"
          >
            Tentar de novo
          </button>
        </div>
      );
    }
    if (!sessoes) return <p className="text-base text-slate-600">Carregando…</p>;
    if (sessoes.length === 0) return <p className="text-base text-slate-900">Nenhuma sessão disponível para check-in.</p>;
    if (!sessao) return <SeletorSessao sessoes={sessoes} aoEscolher={escolherSessao} />;

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-base font-semibold text-slate-900">
            {`${formatarSessaoCurta(sessao.startsAt)} · Entraram ${sessao.entraram} de ${sessao.total}`}
          </p>
          <button type="button" onClick={voltarAoSeletor} className="min-h-12 px-3 text-base font-semibold text-blue-800 underline">
            trocar
          </button>
        </div>

        <LeitorQr pausado={!!aberto || enviando || consultando || sucesso || quadroAberto} aoLer={aoLer} />

        {/* Folha fixa embaixo: o cartão fica ao alcance do polegar sem rolar, e o vídeo continua montado atrás. */}
        {(aberto || consultando) && (
          <div
            data-testid="folha-cartao"
            className="fixed inset-x-0 bottom-0 z-10 max-h-[85vh] overflow-y-auto rounded-t-2xl border-t border-slate-300 bg-white shadow-[0_-8px_24px_rgba(15,23,42,0.18)]"
          >
            <div className="mx-auto max-w-lg space-y-3 p-4">
              {consultando && (
                <p role="status" className="text-base font-semibold text-slate-900">
                  Consultando…
                </p>
              )}
              {aberto &&
                (sucesso ? (
                  <p role="status" className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-2xl font-bold text-emerald-900">
                    Entrada registrada
                  </p>
                ) : (
                  <CartaoCheckIn
                    cartao={aberto.cartao}
                    enviando={enviando}
                    erro={erroCartao}
                    aoConfirmar={() => {
                      desbloquearAudio();
                      void enviar((s, ingressoId) => cliente.confirmar({ sessaoId: s, ingressoId }));
                    }}
                    aoLiberarReentrada={(motivo) => {
                      desbloquearAudio();
                      void enviar((s, ingressoId) => cliente.reentrada({ sessaoId: s, ingressoId, motivo }));
                    }}
                    aoFechar={fecharPeloBotao}
                  />
                ))}
            </div>
          </div>
        )}

        <form onSubmit={enviarNumero} className="space-y-2">
          {erroNumero && (
            <p role="alert" className="text-base font-semibold text-red-800">
              {erroNumero}
            </p>
          )}
          <label htmlFor="numero-ingresso" className="block text-sm font-medium text-slate-900">
            Digitar número do ingresso
          </label>
          <div className="flex gap-2">
            <input
              id="numero-ingresso"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              className="min-h-12 min-w-0 flex-1 rounded-lg border border-slate-400 bg-white px-3 font-mono text-base text-slate-900"
            />
            <button
              type="submit"
              disabled={consultando || enviando || sucesso}
              className="min-h-12 rounded-lg bg-slate-900 px-4 text-base font-semibold text-white disabled:opacity-50"
            >
              Buscar
            </button>
          </div>
        </form>

        <UltimasEntradas
          titulo={noPainel ? "Minhas últimas entradas" : "Últimas entradas deste celular"}
          textoVazio={
            noPainel ? "Nenhuma entrada registrada por você nesta sessão." : "Nenhuma entrada registrada neste celular nesta sessão."
          }
          entradas={entradas} aoDesfazer={desfazer} />
      </div>
    );
  }

  const camada = (
    <div data-testid="camada-check-in" className="fixed inset-0 z-50 overflow-y-auto bg-white">
      <div className="mx-auto max-w-lg space-y-4 p-4">
        {props.modo === "PAINEL" ? (
          <div className="flex items-center justify-between gap-3">
            <Link href={`/eventos/${props.eventId}`} className="inline-flex min-h-12 items-center text-base font-semibold text-blue-800 underline">
              Sair
            </Link>
            <button
              type="button"
              onClick={() => setQuadroAberto(true)}
              className="min-h-12 rounded-lg border border-slate-400 bg-white px-4 text-base font-semibold text-slate-900"
            >
              Link da portaria
            </button>
          </div>
        ) : (
          nomeEvento && <p className="text-lg font-bold text-slate-900">{nomeEvento}</p>
        )}
        {corpo()}
      </div>
      {props.modo === "PAINEL" && quadroAberto && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-white">
          <div className="mx-auto max-w-lg p-4">
            <QuadroLinkPortaria eventId={props.eventId} aoFechar={() => setQuadroAberto(false)} />
          </div>
        </div>
      )}
    </div>
  );

  // O <main> do Shell (relative z-10) cria um contexto de empilhamento, e a barra lateral (fixed z-20)
  // ficaria por cima da camada em telas a partir de 640 px. No body, a camada cobre tudo. No servidor e
  // na hidratação ela fica no lugar, para o HTML bater com o do servidor.
  return noNavegador ? createPortal(camada, document.body) : camada;
}
