'use client';

import { useMemo, useState } from 'react';

import {
  formatCurrency,
  formatNumber,
  formatPercent,
  groupByProduct,
  pluralize,
  sumBySize,
  type SalesReport,
} from '../../lib/relatorios';

import { ReportCard, SegmentedControl, ShareBar, SizeGrid, SizeTag, SummaryStrip, TABLE_HEAD_CLASS } from './report-ui';

type SortBy = 'receita' | 'pecas';

export function SalesReportView({ report }: { report: SalesReport }) {
  const [sortBy, setSortBy] = useState<SortBy>('receita');

  const products = useMemo(
    () =>
      groupByProduct(report.items).map((group) => ({
        ...group,
        quantity: group.variants.reduce((sum, variant) => sum + variant.quantity, 0),
        revenue: group.variants.reduce((sum, variant) => sum + variant.totalAmount, 0),
      })),
    [report.items],
  );

  const ranking = useMemo(
    () =>
      [...products].sort((a, b) =>
        sortBy === 'receita' ? b.revenue - a.revenue || b.quantity - a.quantity : b.quantity - a.quantity || b.revenue - a.revenue,
      ),
    [products, sortBy],
  );

  const bySize = useMemo(() => sumBySize(report.items, (item) => item.size, (item) => item.quantity), [report.items]);
  const totalRevenue = products.reduce((sum, product) => sum + product.revenue, 0);
  const totalQuantity = products.reduce((sum, product) => sum + product.quantity, 0);
  const maxBySize = Math.max(1, ...bySize.map((entry) => entry.value));
  const averageTicket = report.totalOrders > 0 ? Math.round(report.totalAmount / report.totalOrders) : 0;

  return (
    <div className="space-y-6">
      <SummaryStrip
        label="Resumo das vendas"
        items={[
          { label: 'Faturamento', value: formatCurrency(report.totalAmount), hint: 'Pedidos pagos ou retirados', valueClassName: 'text-[#4d6a19]' },
          { label: 'Pedidos pagos', value: formatNumber(report.totalOrders), hint: 'Online, presencial e pré-venda' },
          { label: 'Peças vendidas', value: formatNumber(report.totalItems), hint: pluralize(products.length, 'produto diferente', 'produtos diferentes') },
          { label: 'Ticket médio', value: formatCurrency(averageTicket), hint: 'Por pedido' },
        ]}
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <ReportCard
          className="xl:col-span-2"
          title="Produtos mais vendidos"
          description="Peças vendidas em cada tamanho e participação na receita"
          actions={
            <SegmentedControl
              label="Ordenar por"
              value={sortBy}
              onChange={setSortBy}
              options={[{ value: 'receita', label: 'Receita' }, { value: 'pecas', label: 'Peças' }]}
            />
          }
        >
          {(titleId) => (
            <div className="overflow-x-auto">
              <table aria-labelledby={titleId} className="w-full min-w-[640px] text-sm">
                <thead className={TABLE_HEAD_CLASS}>
                  <tr className="text-left">
                    <th scope="col" className="w-12 py-2.5 pl-5 pr-2 font-medium">#</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Produto e tamanhos</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Peças</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Receita</th>
                    <th scope="col" className="w-48 py-2.5 pl-3 pr-5 font-medium">Participação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ranking.map((product, index) => {
                    const share = totalRevenue > 0 ? product.revenue / totalRevenue : 0;
                    return (
                      <tr key={product.productId} className="align-top transition-colors duration-100 hover:bg-slate-50/70">
                        <td className="py-3 pl-5 pr-2 tabular-nums text-slate-400">{index + 1}</td>
                        <td className="px-3 py-3">
                          <p className="font-medium text-slate-800">{product.productName}</p>
                          <SizeGrid label={`Tamanhos de ${product.productName}`}>
                            {product.variants.map((variant) => (
                              <SizeTag key={variant.variantId} size={variant.size} value={formatNumber(variant.quantity)} />
                            ))}
                          </SizeGrid>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-slate-700">{formatNumber(product.quantity)}</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-800">{formatCurrency(product.revenue)}</td>
                        <td className="py-3 pl-3 pr-5">
                          <div className="flex h-5 items-center gap-2">
                            <ShareBar ratio={share} />
                            <span className="w-10 text-right text-xs tabular-nums text-slate-500">{formatPercent(share)}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </ReportCard>

        <ReportCard className="xl:self-start" title="Peças por tamanho" description={`Soma de ${pluralize(totalQuantity, 'peça', 'peças')} em todos os produtos`}>
          {() => (
            <ul aria-label="Peças por tamanho" className="space-y-2.5 px-5 py-4">
              {bySize.map((entry) => {
                const isTop = entry.value === maxBySize;
                return (
                  <li key={entry.size} aria-label={`Tamanho ${entry.size}: ${formatNumber(entry.value)}`} className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`flex h-6 min-w-[2.25rem] items-center justify-center rounded-md border px-1.5 text-[11px] font-semibold ${
                        isTop ? 'border-[#A3D154]/50 bg-[#A3D154]/15 text-[#4d6a19]' : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      {entry.size}
                    </span>
                    <ShareBar ratio={entry.value / maxBySize} className={isTop ? 'bg-[#A3D154]' : 'bg-[#A3D154]/45'} />
                    <span aria-hidden="true" className="w-8 text-right text-sm font-medium tabular-nums text-slate-700">
                      {formatNumber(entry.value)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </ReportCard>
      </div>
    </div>
  );
}
