import { describe, expect, it, vi } from "vitest";
import { criarDetectorQr } from "./detector-qr";

const { prepareZXingModule } = vi.hoisted(() => ({ prepareZXingModule: vi.fn() }));

vi.mock("barcode-detector/ponyfill", () => ({
  prepareZXingModule,
  BarcodeDetector: class {
    async detect() {
      return [];
    }
  },
}));

type Opcoes = { overrides: { locateFile: (caminho: string, prefixo: string) => string } };

describe("criarDetectorQr", () => {
  it("passa ao zxing sempre as mesmas opções, para o .wasm já carregado não ser descartado", async () => {
    await criarDetectorQr();
    await criarDetectorQr();

    const [primeira, segunda] = prepareZXingModule.mock.calls.map((chamada) => chamada[0] as Opcoes);
    expect(primeira?.overrides).toBeDefined();
    expect(segunda?.overrides).toBe(primeira?.overrides);
    expect(primeira?.overrides.locateFile("zxing_reader.wasm", "/_next/")).toBe("/eventos-admin/zxing/zxing_reader.wasm");
    expect(primeira?.overrides.locateFile("zxing_reader.js", "/_next/")).toBe("/_next/zxing_reader.js");
  });
});
