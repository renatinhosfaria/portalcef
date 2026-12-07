import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { DocumentoRelatorio } from "./documento-relatorio";
import { exemploFinanceiro, exemploVendas } from "./exemplos-relatorio";
import { visaoFinanceiro, visaoVendas } from "./visao-relatorio";

const cabecalho = (buffer: Buffer) => buffer.subarray(0, 5).toString();

describe("DocumentoRelatorio (biblioteca real)", () => {
  it("gera um PDF válido do relatório de vendas", async () => {
    expect(cabecalho(await renderToBuffer(<DocumentoRelatorio visao={visaoVendas(exemploVendas)} />))).toBe("%PDF-");
  });

  it("o PDF de vendas leva o bloco de entradas na portaria", () => {
    const texto = JSON.stringify(DocumentoRelatorio({ visao: visaoVendas(exemploVendas) }));
    expect(texto).toContain("Entradas na portaria");
    expect(texto).toContain("Não entraram");
  });

  it("gera um PDF válido do relatório financeiro", async () => {
    expect(cabecalho(await renderToBuffer(<DocumentoRelatorio visao={visaoFinanceiro(exemploFinanceiro)} />))).toBe("%PDF-");
  });

  it("aguenta título com emoji e tabela longa", async () => {
    const visao = {
      ...visaoVendas(exemploVendas),
      evento: "Natal ✨ 2026",
      blocos: [
        {
          titulo: "Tabela longa",
          colunas: ["Item", "Qtd", "Valor"],
          linhas: Array.from({ length: 60 }, (_, i) => [`Linha ${i + 1}`, String(i), `R$ ${i},00`]),
          total: ["Total", "60", "R$ 1.770,00"],
          vazio: "Nada.",
        },
      ],
    };
    expect(cabecalho(await renderToBuffer(<DocumentoRelatorio visao={visao} />))).toBe("%PDF-");
  });

  it("não deixa o emoji chegar ao documento, nem ao título do arquivo", () => {
    const base = visaoVendas(exemploVendas);
    const visao = { ...base, evento: "Natal ✨ 2026", avisos: ["Atenção 🎄 revisar"], cartoes: [{ rotulo: "Total 💰", valor: "R$ 1,00" }] };
    const arvore = DocumentoRelatorio({ visao });
    const texto = JSON.stringify(arvore);
    expect(texto).not.toMatch(/[✨🎄💰]/u);
    expect(texto).toContain("Natal 2026");
    expect(texto).toContain("Atenção revisar");
    expect(arvore.props.title).toBe("Relatório de vendas - Natal 2026");
    expect(visao.evento).toBe("Natal ✨ 2026");
  });
});
