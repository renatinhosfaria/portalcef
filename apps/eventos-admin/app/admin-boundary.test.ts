import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("fronteira do painel administrativo de eventos", () => {
  it("declara pacote, basePath e portas administrativas", () => {
    const manifest = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const config = readFileSync(new URL("../next.config.js", import.meta.url), "utf8");
    expect(manifest).toContain('"name": "@essencia/eventos-admin"');
    expect(manifest).toContain("--port 3016");
    expect(config).toContain('basePath: "/eventos-admin"');
  });

  it("mantém TenantProvider e Shell no layout do painel", () => {
    const layout = readFileSync(new URL("./(painel)/layout.tsx", import.meta.url), "utf8");
    expect(layout).toContain("TenantProvider");
    expect(layout).toContain("<Shell>");
  });

  it("exige sessão no servidor antes de renderizar o painel", () => {
    const layout = readFileSync(new URL("./(painel)/layout.tsx", import.meta.url), "utf8");
    expect(layout).toContain('dynamic = "force-dynamic"');
    expect(layout).toContain("serverApi.get");
    expect(layout).toContain('"/api/auth/me"');
    expect(layout).toContain("cookies()");
    expect(layout).toContain("LOGIN_PUBLIC_URL");
    expect(layout).toContain("https://www.portalcef.com.br/login");
    expect(layout).toContain("http://localhost:3003/login");
  });

  it("não exige sessão nem desenha o Shell no layout raiz", () => {
    const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
    expect(layout).not.toContain("/api/auth/me");
    expect(layout).not.toContain("<Shell>");
    expect(layout).not.toContain("TenantProvider");
  });

  it("só tem fora do painel as pastas api e portaria", () => {
    const pastas = readdirSync(new URL(".", import.meta.url), { withFileTypes: true })
      .filter((entrada) => entrada.isDirectory())
      .map((entrada) => entrada.name)
      .sort();
    expect(pastas).toEqual(["(painel)", "api", "portaria"]);
  });
});
