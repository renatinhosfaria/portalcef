'use client';

import { useMemo } from 'react';

import {
  INTEREST_STATUS_ORDER,
  formatNumber,
  formatPercent,
  getInterestStatusLabel,
  groupByProduct,
  type InterestReport,
} from '../../lib/relatorios';

import { ReportCard, ShareBar, SizeGrid, SizeTag, SummaryStrip, TABLE_HEAD_CLASS, type SummaryItem } from './report-ui';

function orderStatuses(byStatus: Record<string, number>) {
  return Object.entries(byStatus).sort(([a], [b]) => {
    const indexA = INTEREST_STATUS_ORDER.indexOf(a);
    const indexB = INTEREST_STATUS_ORDER.indexOf(b);
    return (indexA < 0 ? INTEREST_STATUS_ORDER.length : indexA) - (indexB < 0 ? INTEREST_STATUS_ORDER.length : indexB) || a.localeCompare(b);
  });
}

export function InterestReportView({ report }: { report: InterestReport }) {
  const products = useMemo(
    () =>
      groupByProduct(report.items)
        .map((group) => ({ ...group, quantity: group.variants.reduce((sum, variant) => sum + variant.quantity, 0) }))
        .sort((a, b) => b.quantity - a.quantity || a.productName.localeCompare(b.productName, 'pt-BR')),
    [report.items],
  );
  const totalQuantity = products.reduce((sum, product) => sum + product.quantity, 0);

  const statusItems: SummaryItem[] = orderStatuses(report.byStatus).map(([status, count]) => ({
    label: getInterestStatusLabel(status),
    value: formatNumber(count),
    hint: report.totalRequests > 0 ? `${formatPercent(count / report.totalRequests)} das solicitações` : undefined,
  }));

  return (
    <div className="space-y-6">
      <SummaryStrip
        label="Resumo do interesse"
        items={[
          { label: 'Solicitações', value: formatNumber(report.totalRequests), hint: 'Interesse em produtos sem estoque', valueClassName: 'text-[#4d6a19]' },
          { label: 'Peças solicitadas', value: formatNumber(report.totalItems), hint: `${formatNumber(products.length)} produtos procurados` },
          ...statusItems,
        ]}
      />

      <ReportCard title="Demanda por produto" description="O que os responsáveis procuraram, por tamanho, para orientar a reposição">
        {(titleId) => (
          <div className="overflow-x-auto">
            <table aria-labelledby={titleId} className="w-full min-w-[560px] text-sm">
              <thead className={TABLE_HEAD_CLASS}>
                <tr className="text-left">
                  <th scope="col" className="w-12 py-2.5 pl-5 pr-2 font-medium">#</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Produto e tamanhos</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Peças</th>
                  <th scope="col" className="w-48 py-2.5 pl-3 pr-5 font-medium">Participação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((product, index) => {
                  const share = totalQuantity > 0 ? product.quantity / totalQuantity : 0;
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
                      <td className="px-3 py-3 text-right font-semibold tabular-nums text-slate-800">{formatNumber(product.quantity)}</td>
                      <td className="py-3 pl-3 pr-5">
                        <div className="flex h-5 items-center gap-2">
                          <ShareBar ratio={share} />
                          <span className="w-10 text-right text-xs tabular-nums text-slate-500">{formatPercent(share)}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {products.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-sm text-slate-500">
                      As solicitações do período não têm produtos associados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </ReportCard>
    </div>
  );
}
