import { partesNoFuso } from "@essencia/shared/eventos/datas";
import { formatarValorIngresso } from "@essencia/shared/eventos/ingresso";

const dois = (n: number) => String(n).padStart(2, "0");

export function formatarReais(centavos: number): string {
  return formatarValorIngresso(centavos);
}

/** Fração de 0 a 1 em porcentagem, com no máximo uma casa decimal ("66,7%", "50%"). */
export function formatarPercentual(fracao: number): string {
  const valor = Math.round(fracao * 1000) / 10;
  return `${String(valor).replace(".", ",")}%`;
}

export function formatarDataHora(iso: string): string {
  const { day, month, year, hour, minute } = partesNoFuso(new Date(iso));
  return `${dois(day)}/${dois(month)}/${year} às ${dois(hour)}:${dois(minute)}`;
}

export function nomeArquivoRelatorio(tipo: "vendas" | "financeiro", titulo: string, geradoEmIso: string): string {
  const slug = titulo
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  const { day, month, year } = partesNoFuso(new Date(geradoEmIso));
  return `relatorio-${tipo}-${slug || "evento"}-${year}-${dois(month)}-${dois(day)}.pdf`;
}
