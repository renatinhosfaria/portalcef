/**
 * Contratos e helpers dos relatórios da loja.
 *
 * Os tipos refletem o shape real devolvido por `ShopReportsService`
 * e por `getPreSaleSummary` (LOJA-08). Valores monetários chegam em centavos.
 */

export type ReportTab = 'vendas' | 'estoque' | 'interesse' | 'pre-venda';
export type PeriodReportTab = Exclude<ReportTab, 'pre-venda'>;

export interface SalesReportItem {
  productId: string;
  productName: string;
  variantId: string;
  size: string;
  quantity: number;
  totalAmount: number;
}

export interface SalesReport {
  totalOrders: number;
  totalAmount: number;
  totalItems: number;
  items: SalesReportItem[];
}

export const MOVEMENT_TYPES = ['ENTRADA', 'VENDA_ONLINE', 'VENDA_PRESENCIAL', 'AJUSTE', 'RESERVA', 'LIBERACAO'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];
export type Movements = Record<MovementType, number>;

export interface InventoryReportItem {
  productId: string;
  productName: string;
  variantId: string;
  size: string;
  quantity: number;
  reservedQuantity: number;
  movements: Movements;
}

export interface InventoryReport {
  summary: Movements;
  items: InventoryReportItem[];
}

export interface InterestReportItem {
  productId: string;
  productName: string;
  variantId: string;
  size: string;
  quantity: number;
}

export interface InterestReport {
  totalRequests: number;
  totalItems: number;
  byStatus: Record<string, number>;
  items: InterestReportItem[];
}

export interface PreSaleSummaryItem {
  productId: string;
  variantId: string;
  productName: string;
  variantSize: string;
  variantSku: string | null;
  reservedQuantity: number;
  paidQuantity: number;
  pickedUpQuantity: number;
  totalQuantity: number;
  customers: Array<{ name: string; phone: string }>;
}

export interface ReportByTab {
  vendas: SalesReport;
  estoque: InventoryReport;
  interesse: InterestReport;
}

/** Peças livres para venda: saldo menos o que está reservado. */
export function availableQuantity(item: { quantity: number; reservedQuantity: number }): number {
  return Math.max(0, item.quantity - item.reservedQuantity);
}

export function sumMovements(list: Movements[]): Movements {
  const total = Object.fromEntries(MOVEMENT_TYPES.map((type) => [type, 0])) as Movements;
  for (const movements of list) {
    for (const type of MOVEMENT_TYPES) total[type] += movements[type];
  }
  return total;
}

export const REPORT_ENDPOINTS: Record<PeriodReportTab, string> = {
  vendas: 'sales',
  estoque: 'inventory',
  interesse: 'interest',
};

// ==================== PERÍODO ====================

export interface Period {
  start: string;
  end: string;
}

export type PeriodPresetId = 'este-mes' | 'mes-passado' | 'ultimos-30-dias' | 'este-ano';

export interface PeriodPreset extends Period {
  id: PeriodPresetId;
  label: string;
}

const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Formata no fuso local do navegador; `toISOString` deslocaria o dia. */
export function toInputDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseInputDate(value: string): { year: number; month: number; day: number } | null {
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function getPeriodPresets(today: Date): PeriodPreset[] {
  const year = today.getFullYear();
  const month = today.getMonth();
  const thirtyDaysAgo = new Date(year, month, today.getDate() - 29);

  return [
    { id: 'este-mes', label: 'Este mês', start: toInputDate(new Date(year, month, 1)), end: toInputDate(new Date(year, month + 1, 0)) },
    { id: 'mes-passado', label: 'Mês passado', start: toInputDate(new Date(year, month - 1, 1)), end: toInputDate(new Date(year, month, 0)) },
    { id: 'ultimos-30-dias', label: 'Últimos 30 dias', start: toInputDate(thirtyDaysAgo), end: toInputDate(today) },
    { id: 'este-ano', label: 'Este ano', start: `${year}-01-01`, end: `${year}-12-31` },
  ];
}

export function isPeriodValid(period: Period): boolean {
  return Boolean(parseInputDate(period.start) && parseInputDate(period.end) && period.start <= period.end);
}

function formatDay(day: number): string {
  return day === 1 ? '1º' : String(day);
}

export function describePeriod(period: Period): string {
  const start = parseInputDate(period.start);
  const end = parseInputDate(period.end);
  if (!start || !end) return '';

  const endText = `${formatDay(end.day)} de ${MONTHS[end.month - 1]} de ${end.year}`;
  if (period.start === period.end) return endText;
  if (start.year === end.year && start.month === end.month) {
    return `${formatDay(start.day)} a ${endText}`;
  }
  if (start.year === end.year) {
    return `${formatDay(start.day)} de ${MONTHS[start.month - 1]} a ${endText}`;
  }
  return `${formatDay(start.day)} de ${MONTHS[start.month - 1]} de ${start.year} a ${endText}`;
}

export function countDays(period: Period): number {
  const start = parseInputDate(period.start);
  const end = parseInputDate(period.end);
  if (!start || !end) return 0;
  const startUtc = Date.UTC(start.year, start.month - 1, start.day);
  const endUtc = Date.UTC(end.year, end.month - 1, end.day);
  return Math.round((endUtc - startUtc) / 86_400_000) + 1;
}

// ==================== GRADE DE TAMANHOS ====================

const LETTER_SIZES = ['RN', 'PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG', 'EG', 'EGG'];

function sizeRank(size: string): [number, number] {
  const normalized = size.trim().toUpperCase();
  if (/^\d+$/.test(normalized)) return [0, Number(normalized)];
  const letterIndex = LETTER_SIZES.indexOf(normalized);
  if (letterIndex >= 0) return [1, letterIndex];
  return [2, 0];
}

/** Numéricos (1, 2, 04, 10) antes das letras (PP…GG), e o resto em ordem alfabética. */
export function compareSizes(a: string, b: string): number {
  const [groupA, valueA] = sizeRank(a);
  const [groupB, valueB] = sizeRank(b);
  if (groupA !== groupB) return groupA - groupB;
  if (valueA !== valueB) return valueA - valueB;
  return a.localeCompare(b, 'pt-BR');
}

export interface ProductGroup<T> {
  productId: string;
  productName: string;
  variants: T[];
}

export function groupByProduct<T extends { productId: string; productName: string }>(
  items: T[],
  getSize: (item: T) => string = (item) => (item as T & { size: string }).size,
): ProductGroup<T>[] {
  const groups = new Map<string, ProductGroup<T>>();
  for (const item of items) {
    const group = groups.get(item.productId) ?? { productId: item.productId, productName: item.productName, variants: [] };
    group.variants.push(item);
    groups.set(item.productId, group);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    variants: [...group.variants].sort((a, b) => compareSizes(getSize(a), getSize(b))),
  }));
}

/** "02" e "2" são o mesmo tamanho cadastrado de formas diferentes. */
export function normalizeSize(size: string): string {
  const trimmed = size.trim();
  return /^\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed.toUpperCase();
}

/** Soma quantidades por tamanho, na ordem da grade. */
export function sumBySize<T>(items: T[], getSize: (item: T) => string, getValue: (item: T) => number) {
  const totals = new Map<string, number>();
  for (const item of items) {
    const size = normalizeSize(getSize(item));
    totals.set(size, (totals.get(size) ?? 0) + getValue(item));
  }
  return [...totals.entries()]
    .map(([size, value]) => ({ size, value }))
    .sort((a, b) => compareSizes(a.size, b.size));
}

// ==================== FORMATAÇÃO ====================

const currencyFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numberFormatter = new Intl.NumberFormat('pt-BR');
const percentFormatter = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });

export function formatCurrency(cents: number): string {
  return currencyFormatter.format(cents / 100);
}

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

export function formatPercent(ratio: number): string {
  return percentFormatter.format(ratio).replace(/\s/g, '');
}

/** Usa o sinal de menos tipográfico (U+2212), que alinha com o "+". */
export function formatSigned(value: number): string {
  if (value > 0) return `+${formatNumber(value)}`;
  if (value < 0) return `−${formatNumber(Math.abs(value))}`;
  return '0';
}

export function pluralize(count: number, singular: string, plural: string): string {
  return `${formatNumber(count)} ${count === 1 ? singular : plural}`;
}

const INTEREST_STATUS_LABELS: Record<string, string> = {
  PENDENTE: 'Pendentes',
  CONTATADO: 'Contatados',
  CONVERTIDO: 'Convertidos',
  CANCELADO: 'Cancelados',
};

export const INTEREST_STATUS_ORDER = ['PENDENTE', 'CONTATADO', 'CONVERTIDO', 'CANCELADO'];

/** Status conhecidos na ordem do fluxo; os desconhecidos vão para o fim, em ordem alfabética. */
export function orderInterestStatuses(byStatus: Record<string, number>): Array<[string, number]> {
  const rank = (status: string) => {
    const index = INTEREST_STATUS_ORDER.indexOf(status);
    return index < 0 ? INTEREST_STATUS_ORDER.length : index;
  };
  return Object.entries(byStatus).sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

export function getInterestStatusLabel(status: string): string {
  if (INTEREST_STATUS_LABELS[status]) return INTEREST_STATUS_LABELS[status];
  const text = status.toLowerCase().replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
