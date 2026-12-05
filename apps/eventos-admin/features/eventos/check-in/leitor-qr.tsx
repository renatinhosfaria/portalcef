"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { criarDetectorQr, type DetectorQr } from "./detector-qr";

const INTERVALO_LEITURA_MS = 250;

const MSG_BLOQUEADA =
  "A câmera está bloqueada. Libere o acesso nas configurações do navegador e toque em Ligar câmera de novo. Enquanto isso, digite o número do ingresso.";
const MSG_SEM_CAMERA = "Este aparelho não tem câmera disponível. Digite o número do ingresso.";
const MSG_FALHA_LEITURA = "Não foi possível ler QR neste aparelho. Digite o número do ingresso.";
const MSG_GENERICA = "Não foi possível abrir a câmera. Digite o número do ingresso.";

function mensagemDoErro(erro: unknown): string {
  const nome = erro instanceof Error ? erro.name : (erro as { name?: string } | null)?.name;
  if (nome === "NotAllowedError") return MSG_BLOQUEADA;
  if (nome === "NotFoundError") return MSG_SEM_CAMERA;
  return MSG_GENERICA;
}

type WakeLockSentinelLike = { release(): Promise<void> };

export function LeitorQr({ pausado, aoLer }: { pausado: boolean; aoLer: (codigo: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const detectorRef = useRef<DetectorQr | null>(null);
  const pausadoRef = useRef(pausado);
  const aoLerRef = useRef(aoLer);
  const [ligada, setLigada] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    pausadoRef.current = pausado;
    aoLerRef.current = aoLer;
  }, [pausado, aoLer]);

  const montadoRef = useRef(true);
  const iniciandoRef = useRef(false);

  const desligar = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
    detectorRef.current = null;
  }, []);

  const ligar = useCallback(async () => {
    if (iniciandoRef.current) return;
    iniciandoRef.current = true;
    setErro(null);
    let stream: MediaStream | null = null;
    let wakeLock: WakeLockSentinelLike | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (!montadoRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const detector = await criarDetectorQr();
      if (!montadoRef.current) {
        desligar();
        return;
      }
      detectorRef.current = detector;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      try {
        wakeLock = (await (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<WakeLockSentinelLike> } }).wakeLock?.request("screen")) ?? null;
      } catch {
        wakeLock = null;
      }
      if (!montadoRef.current) {
        void wakeLock?.release().catch(() => undefined);
        desligar();
        return;
      }
      wakeLockRef.current = wakeLock;
      setLigada(true);
    } catch (e) {
      desligar();
      if (montadoRef.current) setErro(mensagemDoErro(e));
    } finally {
      iniciandoRef.current = false;
    }
  }, [desligar]);

  // Laço de leitura: pula o ciclo se estiver pausado ou se a leitura anterior não terminou.
  useEffect(() => {
    if (!ligada) return;
    let ocupado = false;
    const id = setInterval(() => {
      const video = videoRef.current;
      const detector = detectorRef.current;
      if (pausadoRef.current || ocupado || !video || !detector) return;
      ocupado = true;
      detector
        .detectar(video)
        .then((codigo) => {
          if (codigo && !pausadoRef.current && montadoRef.current) aoLerRef.current(codigo);
        })
        .catch((e: unknown) => {
          // Falha do detector (ex.: wasm não carregou): desliga a câmera e manda digitar o número.
          console.error("Falha ao ler QR", e);
          clearInterval(id);
          desligar();
          if (montadoRef.current) {
            setLigada(false);
            setErro(MSG_FALHA_LEITURA);
          }
        })
        .finally(() => {
          ocupado = false;
        });
    }, INTERVALO_LEITURA_MS);
    return () => clearInterval(id);
  }, [ligada, desligar]);

  // Ao desmontar: para as trilhas e solta a tela acesa.
  useEffect(() => {
    montadoRef.current = true;
    return () => {
      montadoRef.current = false;
      desligar();
    };
  }, [desligar]);

  // Prévia quadrada com no máximo 40% da altura da tela: o topo e o campo de número continuam à vista.
  return (
    <div className="space-y-3">
      <video ref={videoRef} playsInline muted className={ligada ? "mx-auto block aspect-square max-h-[40vh] w-full max-w-[40vh] rounded-lg bg-black object-cover" : "hidden"} />
      {!ligada && (
        <button
          type="button"
          onClick={() => void ligar()}
          className="min-h-12 w-full rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
        >
          Ligar câmera
        </button>
      )}
      {erro && (
        <p role="alert" className="text-sm text-destructive">
          {erro}
        </p>
      )}
    </div>
  );
}
