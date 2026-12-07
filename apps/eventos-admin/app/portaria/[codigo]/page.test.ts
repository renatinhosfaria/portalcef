import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("página pública da portaria", () => {
  const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

  it("não indexa e não vaza o link por referrer", () => {
    expect(source).toContain("export const metadata");
    expect(source).toContain('title: "Check-in | Essência"');
    expect(source).toContain("robots: { index: false, follow: false }");
    expect(source).toContain('description: "Check-in na portaria do evento."');
    expect(source).toContain('referrer: "no-referrer"');
  });

  it("repassa o código para a TelaPortaria", () => {
    expect(source).toContain("<TelaPortaria codigo={codigo} />");
  });
});
