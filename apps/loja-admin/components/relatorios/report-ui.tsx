'use client';

import { AlertTriangle, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';

// ==================== RESUMO ====================

export interface SummaryItem {
  label: string;
  value: string;
  hint?: string;
  /** Cor do marcador ao lado do rótulo, quando o valor tem uma legenda visual. */
  dotClassName?: string;
  valueClassName?: string;
}

const DESKTOP_COLUMNS: Record<number, string> = {
  2: 'lg:grid-cols-2',
  3: 'lg:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'lg:grid-cols-6',
};

/**
 * Faixa de totais numa única superfície, separada por linhas finas.
 * O primeiro item ocupa a linha inteira no celular quando a quantidade é ímpar.
 */
export function SummaryStrip({ label, items, footer }: { label: string; items: SummaryItem[]; footer?: ReactNode }) {
  const oddCount = items.length % 2 === 1;
  return (
    <section aria-label={label} className="admin-card">
      <dl className={`grid grid-cols-2 gap-px bg-slate-100 ${DESKTOP_COLUMNS[Math.min(items.length, 6)] ?? 'lg:grid-cols-4'}`}>
        {items.map((item, index) => (
          <div key={item.label} className={`bg-white px-5 py-4 ${oddCount && index === 0 ? 'col-span-2 lg:col-span-1' : ''}`}>
            <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
              {item.dotClassName && <span aria-hidden="true" className={`h-2 w-2 rounded-full ${item.dotClassName}`} />}
              {item.label}
            </dt>
            <dd className={`mt-1.5 text-2xl font-semibold leading-tight tracking-tight tabular-nums ${item.valueClassName ?? 'text-slate-800'}`}>
              {item.value}
            </dd>
            {item.hint && <dd className="mt-1 text-xs text-slate-500">{item.hint}</dd>}
          </div>
        ))}
      </dl>
      {footer && <div className="border-t border-slate-100 px-5 py-4">{footer}</div>}
    </section>
  );
}

// ==================== CARTÃO ====================

export function ReportCard({
  title,
  description,
  actions,
  className = '',
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
  children: (titleId: string) => ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={`admin-card flex flex-col ${className}`}>
      <header className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id={titleId} className="text-base font-semibold tracking-tight text-slate-800">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
        </div>
        {actions}
      </header>
      {children(titleId)}
    </section>
  );
}

// ==================== GRADE DE TAMANHOS ====================

export type SizeTagTone = 'neutral' | 'danger';

const SIZE_TAG_TONES: Record<SizeTagTone, { box: string; size: string; value: string }> = {
  neutral: { box: 'border-slate-200', size: 'bg-slate-50 text-slate-700 border-slate-200', value: 'text-slate-500' },
  danger: { box: 'border-red-200', size: 'bg-red-50 text-red-700 border-red-200', value: 'text-red-600' },
};

/** Etiqueta no formato de etiqueta de roupa: tamanho à esquerda, quantidade à direita. */
export function SizeTag({ size, value, label, tone = 'neutral' }: { size: string; value: string; label?: string; tone?: SizeTagTone }) {
  const styles = SIZE_TAG_TONES[tone];
  return (
    <li
      aria-label={label ?? `Tamanho ${size}: ${value}`}
      title={label ?? `Tamanho ${size}: ${value}`}
      className={`inline-flex h-6 items-stretch overflow-hidden rounded-md border bg-white text-[11px] leading-none ${styles.box}`}
    >
      <span aria-hidden="true" className={`flex min-w-[1.5rem] items-center justify-center border-r px-1.5 font-semibold ${styles.size}`}>
        {size}
      </span>
      <span aria-hidden="true" className={`flex items-center px-1.5 font-medium tabular-nums ${styles.value}`}>{value}</span>
    </li>
  );
}

export function SizeGrid({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="mt-1.5 flex flex-wrap gap-1">
      {children}
    </ul>
  );
}

// ==================== BARRAS ====================

export function ShareBar({ ratio, className = 'bg-[#A3D154]' }: { ratio: number; className?: string }) {
  const width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
  return (
    <div aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${className}`} style={{ width }} />
    </div>
  );
}

export interface StackSegment {
  key: string;
  value: number;
  className: string;
}

/** Barra empilhada das etapas; recebe a legenda pronta no rótulo acessível. */
export function StackedBar({ segments, label, size = 'md' }: { segments: StackSegment[]; label: string; size?: 'sm' | 'md' }) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  return (
    <div
      role="img"
      aria-label={label}
      className={`flex w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 ${size === 'sm' ? 'h-1.5' : 'h-2.5'}`}
    >
      {total > 0 && segments.filter((segment) => segment.value > 0).map((segment) => (
        <div key={segment.key} className={segment.className} style={{ width: `${(segment.value / total) * 100}%` }} />
      ))}
    </div>
  );
}

// ==================== CONTROLE SEGMENTADO ====================

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 rounded-lg bg-slate-100 p-0.5">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A3D154]/40 ${
              active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

// ==================== ESTADOS ====================

export function ReportSkeleton() {
  return (
    <div aria-busy="true" className="space-y-6">
      <span className="sr-only">Carregando relatório…</span>
      <div className="admin-card grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-4" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="bg-white px-5 py-4">
            <div className="h-3 w-20 animate-pulse rounded bg-slate-100" />
            <div className="mt-3 h-7 w-28 animate-pulse rounded bg-slate-100" />
            <div className="mt-2 h-3 w-24 animate-pulse rounded bg-slate-50" />
          </div>
        ))}
      </div>
      <div className="admin-card" aria-hidden="true">
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="h-4 w-44 animate-pulse rounded bg-slate-100" />
        </div>
        <div className="divide-y divide-slate-100">
          {[0, 1, 2, 3, 4].map((index) => (
            <div key={index} className="flex items-center gap-4 px-5 py-4">
              <div className="h-4 w-6 animate-pulse rounded bg-slate-50" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
                <div className="h-3 w-1/4 animate-pulse rounded bg-slate-50" />
              </div>
              <div className="h-4 w-16 animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ReportEmpty({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="admin-card flex flex-col items-center px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-50 ring-1 ring-slate-100">
        <Icon aria-hidden="true" className="h-6 w-6 text-slate-400" />
      </div>
      <h2 className="mt-4 text-base font-semibold text-slate-800">{title}</h2>
      <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ReportError({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="admin-card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50">
          <AlertTriangle aria-hidden="true" className="h-5 w-5 text-red-600" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-slate-800">{title}</h2>
          <p className="mt-0.5 text-sm text-slate-500">{message}</p>
        </div>
      </div>
      <button type="button" onClick={onRetry} className="btn-admin btn-admin-secondary btn-admin-sm self-start sm:self-auto">
        Tentar novamente
      </button>
    </div>
  );
}

/** Célula numérica: zero aparece como traço discreto para não poluir a leitura. */
export function NumberCell({ value, children, strong = false }: { value: number; children: ReactNode; strong?: boolean }) {
  return (
    <td className={`px-3 py-3 text-right tabular-nums ${value === 0 ? 'text-slate-300' : strong ? 'font-semibold text-slate-800' : 'text-slate-700'}`}>
      {value === 0 ? '—' : children}
    </td>
  );
}

export const TABLE_HEAD_CLASS = 'bg-slate-50/80 text-[11px] font-medium uppercase tracking-wide text-slate-500';
