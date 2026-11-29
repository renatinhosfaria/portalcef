'use client';

import { useMemo } from 'react';

import {
  formatNumber,
  formatPercent,
  groupByProduct,
  pluralize,
  type PreSaleSummaryItem,
} from '../../lib/relatorios';

import { NumberCell, ReportCard, StackedBar, SummaryStrip, TABLE_HEAD_CLASS } from './report-ui';

/** Cores das etapas, as mesmas usadas nos status de pedido do admin. */
const STAGES = [
  { key: 'reservedQuantity', label: 'Reservado', hint: 'Aguardando pagamento', dot: 'bg-amber-400', text: 'text-amber-700' },
  { key: 'paidQuantity', label: 'Pago', hint: 'Aguardando retirada', dot: 'bg-blue-500', text: 'text-blue-700' },
  { key: 'pickedUpQuantity', label: 'Retirado', hint: 'Entregue ao responsável', dot: 'bg-emerald-500', text: 'text-emerald-700' },
] as const;

type StageKey = (typeof STAGES)[number]['key'];

function stageSegments(item: Record<StageKey, number>) {
  return STAGES.map((stage) => ({ key: stage.key, value: item[stage.key], className: stage.dot }));
}

function stageLabel(item: Record<StageKey, number>) {
  return STAGES.map((stage) => `${stage.label}: ${formatNumber(item[stage.key])}`).join(', ');
}

export function PreSaleReportView({ items }: { items: PreSaleSummaryItem[] }) {
  const totals = useMemo(
    () =>
      items.reduce(
        (acc, item) => ({
          reservedQuantity: acc.reservedQuantity + item.reservedQuantity,
          paidQuantity: acc.paidQuantity + item.paidQuantity,
          pickedUpQuantity: acc.pickedUpQuantity + item.pickedUpQuantity,
          totalQuantity: acc.totalQuantity + item.totalQuantity,
        }),
        { reservedQuantity: 0, paidQuantity: 0, pickedUpQuantity: 0, totalQuantity: 0 },
      ),
    [items],
  );

  const products = useMemo(
    () =>
      groupByProduct(items, (item) => item.variantSize).map((group) => ({
        ...group,
        totalQuantity: group.variants.reduce((sum, variant) => sum + variant.totalQuantity, 0),
        customers: new Set(group.variants.flatMap((variant) => variant.customers.map((customer) => `${customer.phone}-${customer.name}`))).size,
      })),
    [items],
  );

  const pending = totals.reservedQuantity + totals.paidQuantity;

  return (
    <div className="space-y-6">
      <SummaryStrip
        label="Resumo da pré-venda"
        items={[
          {
            label: 'Total de peças',
            value: formatNumber(totals.totalQuantity),
            hint: `${pluralize(pending, 'peça', 'peças')} ainda a entregar`,
          },
          ...STAGES.map((stage) => ({
            label: stage.label,
            value: formatNumber(totals[stage.key]),
            hint: stage.hint,
            dotClassName: stage.dot,
            valueClassName: stage.text,
          })),
        ]}
        footer={
          <div className="flex items-center gap-4">
            <StackedBar segments={stageSegments(totals)} label={`Andamento da pré-venda. ${stageLabel(totals)}`} />
            <span className="shrink-0 text-xs font-medium tabular-nums text-slate-500">
              {totals.totalQuantity > 0 ? `${formatPercent(totals.pickedUpQuantity / totals.totalQuantity)} entregue` : 'Sem peças'}
            </span>
          </div>
        }
      />

      <ReportCard title="Demanda de pré-venda" description="Peças por tamanho em cada etapa e os responsáveis que encomendaram">
        {(titleId) => (
          <div className="overflow-x-auto">
            <table aria-labelledby={titleId} className="w-full min-w-[860px] text-sm">
              <thead className={TABLE_HEAD_CLASS}>
                <tr className="text-left">
                  <th scope="col" className="py-2.5 pl-5 pr-3 font-medium">Tamanho</th>
                  {STAGES.map((stage) => (
                    <th key={stage.key} scope="col" className="px-3 py-2.5 text-right font-medium">{stage.label}</th>
                  ))}
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Total</th>
                  <th scope="col" className="w-36 px-3 py-2.5 font-medium">Andamento</th>
                  <th scope="col" className="py-2.5 pl-3 pr-5 font-medium">Responsáveis</th>
                </tr>
              </thead>
              {products.map((product) => (
                <tbody key={product.productId} className="border-t border-slate-200 first-of-type:border-t-0">
                  <tr className="bg-slate-50/60">
                    <th scope="rowgroup" colSpan={7} className="py-2.5 pl-5 pr-5 text-left">
                      <span className="font-semibold text-slate-800">{product.productName}</span>
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        {pluralize(product.totalQuantity, 'peça', 'peças')} · {pluralize(product.customers, 'responsável', 'responsáveis')}
                      </span>
                    </th>
                  </tr>
                  {product.variants.map((item) => (
                    <tr key={item.variantId} className="align-top border-t border-slate-100 transition-colors duration-100 hover:bg-slate-50/70">
                      <td className="py-3 pl-5 pr-3">
                        <span className="inline-flex h-6 min-w-[2.25rem] items-center justify-center rounded-md border border-slate-200 bg-slate-50 px-1.5 text-[11px] font-semibold text-slate-700">
                          {item.variantSize}
                        </span>
                        {item.variantSku && <p className="mt-1 text-[11px] text-slate-400">{item.variantSku}</p>}
                      </td>
                      {STAGES.map((stage) => (
                        <NumberCell key={stage.key} value={item[stage.key]}>
                          <span className={stage.text}>{formatNumber(item[stage.key])}</span>
                        </NumberCell>
                      ))}
                      <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-800">{formatNumber(item.totalQuantity)}</td>
                      <td className="px-3 py-3">
                        <div className="flex h-5 items-center">
                          <StackedBar size="sm" segments={stageSegments(item)} label={stageLabel(item)} />
                        </div>
                      </td>
                      <td className="min-w-56 py-3 pl-3 pr-5">
                        <CustomerList customers={item.customers} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </ReportCard>
    </div>
  );
}

function CustomerList({ customers }: { customers: PreSaleSummaryItem['customers'] }) {
  const visible = customers.slice(0, 3);
  const hidden = customers.slice(3);
  const renderCustomer = (customer: PreSaleSummaryItem['customers'][number]) => (
    <li key={`${customer.phone}-${customer.name}`} className="leading-5">
      <span className="font-medium text-slate-700">{customer.name}</span>
      <span className="text-slate-400"> · <span className="tabular-nums">{customer.phone}</span></span>
    </li>
  );

  if (customers.length === 0) return <span className="text-slate-300">—</span>;

  return (
    <div className="text-sm">
      <ul className="space-y-0.5">{visible.map(renderCustomer)}</ul>
      {hidden.length > 0 && (
        <details className="group mt-1">
          <summary className="cursor-pointer list-none text-xs font-medium text-[#5a7a1f] hover:underline">
            <span className="group-open:hidden">Ver mais {pluralize(hidden.length, 'responsável', 'responsáveis')}</span>
            <span className="hidden group-open:inline">Mostrar menos</span>
          </summary>
          <ul className="mt-0.5 space-y-0.5">
            {hidden.map(renderCustomer)}
          </ul>
        </details>
      )}
    </div>
  );
}

