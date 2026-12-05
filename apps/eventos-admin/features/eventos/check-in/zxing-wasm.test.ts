import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const raizApp = join(__dirname, "..", "..", "..");
const sha = (caminho: string) => createHash("sha256").update(readFileSync(caminho)).digest("hex");

describe("wasm do leitor de QR", () => {
  it("a cópia em public é idêntica à do pacote zxing-wasm", () => {
    const original = join(raizApp, "node_modules", "zxing-wasm", "dist", "reader", "zxing_reader.wasm");
    expect(sha(join(raizApp, "public", "zxing", "zxing_reader.wasm"))).toBe(sha(original));
  });

  it("a versão do zxing-wasm do app é a que o barcode-detector declara", () => {
    const app = JSON.parse(readFileSync(join(raizApp, "package.json"), "utf8"));
    const detector = JSON.parse(readFileSync(join(raizApp, "node_modules", "barcode-detector", "package.json"), "utf8"));
    expect(app.dependencies["zxing-wasm"]).toBe(detector.dependencies["zxing-wasm"]);
  });
});
