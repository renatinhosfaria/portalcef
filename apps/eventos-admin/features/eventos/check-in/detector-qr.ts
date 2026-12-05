export interface DetectorQr {
  detectar(video: HTMLVideoElement): Promise<string | null>;
}

const CAMINHO_WASM = "/eventos-admin/zxing/zxing_reader.wasm";

// Objeto único: o zxing compara as opções por referência e, se mudarem, descarta o .wasm já carregado.
const OPCOES_ZXING = {
  overrides: {
    locateFile: (caminho: string, prefixo: string) => (caminho.endsWith(".wasm") ? CAMINHO_WASM : prefixo + caminho),
  },
};

type DetectorComDetect = { detect(imagem: HTMLVideoElement): Promise<Array<{ rawValue: string }>> };

function paraDetector(detector: DetectorComDetect): DetectorQr {
  return {
    async detectar(video) {
      const achados = await detector.detect(video);
      return achados[0]?.rawValue ?? null;
    },
  };
}

/**
 * Usa o BarcodeDetector nativo quando o navegador lê QR; senão, o ponyfill
 * (zxing em WASM, servido pelo próprio app, sem CDN). O ponyfill só é
 * importado sob demanda para não entrar na renderização no servidor.
 */
export async function criarDetectorQr(): Promise<DetectorQr> {
  const Nativo = (globalThis as { BarcodeDetector?: typeof import("barcode-detector/ponyfill").BarcodeDetector }).BarcodeDetector;
  if (Nativo) {
    const formatos = await Nativo.getSupportedFormats();
    if (formatos.includes("qr_code")) {
      return paraDetector(new Nativo({ formats: ["qr_code"] }));
    }
  }

  const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
  prepareZXingModule(OPCOES_ZXING);
  return paraDetector(new BarcodeDetector({ formats: ["qr_code"] }));
}
