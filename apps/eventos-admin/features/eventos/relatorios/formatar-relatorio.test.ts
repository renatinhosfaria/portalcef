import { describe, expect, it } from "vitest";
import { formatarDataHora, formatarPercentual, formatarReais, nomeArquivoRelatorio } from "./formatar-relatorio";

describe("formatar-relatorio", () => {
  it("formata reais", () => {
    expect(formatarReais(16200)).toBe("R$ 162,00");
  });

  it("formata percentual com no máximo uma casa", () => {
    expect(formatarPercentual(0.5)).toBe("50%");
    expect(formatarPercentual(4 / 6)).toBe("66,7%");
    expect(formatarPercentual(0)).toBe("0%");
    expect(formatarPercentual(1)).toBe("100%");
  });

  it("formata data e hora no fuso de São Paulo", () => {
    expect(formatarDataHora("2026-12-07T22:00:00.000Z")).toBe("07/12/2026 às 19:00");
    expect(formatarDataHora("2026-12-08T02:30:00.000Z")).toBe("07/12/2026 às 23:30");
  });

  it("monta o nome do arquivo", () => {
    expect(nomeArquivoRelatorio("vendas", "Espetáculo de Natal", "2026-12-04T01:30:00.000Z")).toBe("relatorio-vendas-espetaculo-de-natal-2026-12-03.pdf");
    expect(nomeArquivoRelatorio("financeiro", "Natal ✨ / Gala", "2026-12-03T15:00:00.000Z")).toBe("relatorio-financeiro-natal-gala-2026-12-03.pdf");
    expect(nomeArquivoRelatorio("vendas", "✨✨", "2026-12-03T15:00:00.000Z")).toBe("relatorio-vendas-evento-2026-12-03.pdf");
  });

  it("limita o título a 60 caracteres no nome do arquivo", () => {
    expect(nomeArquivoRelatorio("vendas", "a".repeat(100), "2026-12-03T15:00:00.000Z")).toBe(`relatorio-vendas-${"a".repeat(60)}-2026-12-03.pdf`);
  });
});
