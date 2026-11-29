'use client';

import { useMemo, useState } from 'react';

import {
  formatNumber,
  formatSigned,
  groupByProduct,
  pluralize,
  type InventoryReport,
  type Movements,
} from '../../lib/relatorios';

import { NumberCell, ReportCard, SegmentedControl, SizeGrid, SizeTag, SummaryStrip, TABLE_HEAD_CLASS } from './report-ui';

type Filter = 'com-movimento' | 'todos';

function available(item: { quantity: number; reservedQuantity: number }) {
  return Math.max(0, item.quantity - item.reservedQuantity);
}

function sumMovements(list: Movements[]): Movements {
  return list.reduce(
    (acc, movements) => ({
      ENTRADA: acc.ENTRADA + movements.ENTRADA,
      VENDA_ONLINE: acc.VENDA_ONLINE + movements.VENDA_ONLINE,
      VENDA_PRESENCIAL: acc.VENDA_PRESENCIAL + movements.VENDA_PRESENCIAL,
      AJUSTE: acc.AJUSTE + movements.AJUSTE,
      RESERVA: acc.RESERVA + movements.RESERVA,
      LIBERACAO: acc.LIBERACAO + movements.LIBERACAO,
    }),
    { ENTRADA: 0, VENDA_ONLINE: 0, VENDA_PRESENCIAL: 0, AJUSTE: 0, RESERVA: 0, LIBERACAO: 0 },
  );
}

export function InventoryReportView({ report }: { report: InventoryReport }) {
  const [filter, setFilter] = useState<Filter>('com-movimento');

  const products = useMemo(
    () =>
      groupByProduct(report.items)
        .map((group) => {
          const movements = sumMovements(group.variants.map((variant) => variant.movements));
          return {
            ...group,
            movements,
            hasMovement: Object.values(movements).some((value) => value !== 0),
            quantity: group.variants.reduce((sum, variant) => sum + variant.quantity, 0),
            available: group.variants.reduce((sum, variant) => sum + available(variant), 0),
            reserved: group.variants.reduce((sum, variant) => sum + variant.reservedQuantity, 0),
          };
        })
        .sort((a, b) => a.productName.localeCompare(b.productName, 'pt-BR')),
    [report.items],
  );

  const { summary } = report;
  const sales = summary.VENDA_ONLINE + summary.VENDA_PRESENCIAL;
  const totalQuantity = report.items.reduce((sum, item) => sum + item.quantity, 0);
  const totalAvailable = report.items.reduce((sum, item) => sum + available(item), 0);
  const soldOut = report.items.filter((item) => available(item) === 0).length;
  const withMovement = products.filter((product) => product.hasMovement);
  const visible = filter === 'com-movimento' ? withMovement : products;

  return (
    <div className="space-y-6">
      <SummaryStrip
        label="Resumo do estoque"
        items={[
          { label: 'Entradas', value: formatSigned(summary.ENTRADA), hint: 'Reposição no período' },
          {
            label: 'Vendas',
            value: formatSigned(sales),
            hint: `${formatNumber(Math.abs(summary.VENDA_PRESENCIAL))} presencial · ${formatNumber(Math.abs(summary.VENDA_ONLINE))} online`,
          },
          { label: 'Ajustes', value: formatSigned(summary.AJUSTE), hint: 'Correções manuais' },
          {
            label: 'Reservas',
            value: formatNumber(Math.abs(summary.RESERVA)),
            hint: pluralize(summary.LIBERACAO, 'liberada', 'liberadas'),
          },
          {
            label: 'Saldo atual',
            value: formatNumber(totalQuantity),
            hint: `${formatNumber(totalAvailable)} disponíveis · ${pluralize(soldOut, 'variação esgotada', 'variações esgotadas')}`,
            valueClassName: 'text-[#4d6a19]',
          },
        ]}
      />

      <ReportCard
        title="Movimentação por produto"
        description="Lançamentos do período e o disponível hoje em cada tamanho"
        actions={
          <SegmentedControl
            label="Produtos exibidos"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'com-movimento', label: `Com movimentação (${withMovement.length})` },
              { value: 'todos', label: `Todos os produtos (${products.length})` },
            ]}
          />
        }
      >
        {(titleId) => (
          <div className="overflow-x-auto">
            <table aria-labelledby={titleId} className="w-full min-w-[720px] text-sm">
              <thead className={TABLE_HEAD_CLASS}>
                <tr className="text-left">
                  <th scope="col" className="py-2.5 pl-5 pr-3 font-medium">Produto · disponível por tamanho</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Entradas</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Vendas</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Ajustes</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Reservas</th>
                  <th scope="col" className="py-2.5 pl-3 pr-5 text-right font-medium">Saldo atual</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((product) => {
                  const productSales = product.movements.VENDA_ONLINE + product.movements.VENDA_PRESENCIAL;
                  return (
                    <tr key={product.productId} className="align-top transition-colors duration-100 hover:bg-slate-50/70">
                      <td className="py-3 pl-5 pr-3">
                        <p className="font-medium text-slate-800">{product.productName}</p>
                        <SizeGrid label={`Disponível por tamanho de ${product.productName}`}>
                          {product.variants.map((variant) => {
                            const free = available(variant);
                            return free === 0 ? (
                              <SizeTag key={variant.variantId} size={variant.size} value="0" tone="danger" label={`Tamanho ${variant.size}: esgotado`} />
                            ) : (
                              <SizeTag key={variant.variantId} size={variant.size} value={formatNumber(free)} label={`Tamanho ${variant.size}: ${formatNumber(free)} disponíveis`} />
                            );
                          })}
                        </SizeGrid>
                      </td>
                      <NumberCell value={product.movements.ENTRADA}>{formatSigned(product.movements.ENTRADA)}</NumberCell>
                      <NumberCell value={productSales}>{formatSigned(productSales)}</NumberCell>
                      <NumberCell value={product.movements.AJUSTE}>{formatSigned(product.movements.AJUSTE)}</NumberCell>
                      <NumberCell value={product.movements.RESERVA}>{formatNumber(Math.abs(product.movements.RESERVA))}</NumberCell>
                      <td className="py-3 pl-3 pr-5 text-right">
                        <p className="font-semibold tabular-nums text-slate-800">{formatNumber(product.quantity)}</p>
                        {product.reserved > 0 && (
                          <p className="text-xs tabular-nums text-slate-500">{pluralize(product.reserved, 'reservada', 'reservadas')}</p>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500">
                      {products.length === 0 ? 'Nenhum produto com estoque cadastrado.' : 'Nenhum produto teve movimentação neste período.'}
                      {products.length > 0 && (
                        <button type="button" onClick={() => setFilter('todos')} className="ml-1 font-medium text-[#5a7a1f] hover:underline">
                          Ver todos os produtos
                        </button>
                      )}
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
