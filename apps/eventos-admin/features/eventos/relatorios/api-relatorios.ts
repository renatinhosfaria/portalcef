import type { RelatorioFinanceiroEvento, RelatorioVendasEvento } from "@essencia/shared/types";
import { buscarApi } from "../buscar-api";

function baseRelatorios(eventId: string): string {
  return `/eventos-admin/api/eventos/admin/${eventId}/relatorios`;
}

export function obterRelatorioVendas(eventId: string): Promise<RelatorioVendasEvento> {
  return buscarApi(`${baseRelatorios(eventId)}/vendas`);
}

export function obterRelatorioFinanceiro(eventId: string): Promise<RelatorioFinanceiroEvento> {
  return buscarApi(`${baseRelatorios(eventId)}/financeiro`);
}
