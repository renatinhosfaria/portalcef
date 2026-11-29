'use client';

import { toast } from '@essencia/ui/components/toaster';
import { FileSpreadsheet, Info, Loader2, Package, ShoppingBag, Sparkles, TrendingUp, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';

import { InterestReportView } from '../../components/relatorios/interest-report';
import { InventoryReportView } from '../../components/relatorios/inventory-report';
import { PeriodFilter } from '../../components/relatorios/period-filter';
import { PreSaleReportView } from '../../components/relatorios/pre-sale-report';
import { ReportEmpty, ReportError, ReportSkeleton } from '../../components/relatorios/report-ui';
import { SalesReportView } from '../../components/relatorios/sales-report';
import { apiFetch } from '../../lib/api';
import {
  REPORT_ENDPOINTS,
  describePeriod,
  getPeriodPresets,
  type InterestReport,
  type InventoryReport,
  type Period,
  type PeriodReportTab,
  type PreSaleSummaryItem,
  type ReportByTab,
  type ReportTab,
  type SalesReport,
} from '../../lib/relatorios';
import { baixarRelatorioExcel, type EntradaExportacao } from '../../lib/relatorios-excel';

const PRE_SALE_ERROR_MESSAGE = 'Não foi possível carregar o relatório de pré-venda';

const TABS: Array<{ id: ReportTab; label: string; icon: LucideIcon }> = [
  { id: 'vendas', label: 'Vendas', icon: TrendingUp },
  { id: 'estoque', label: 'Estoque', icon: Package },
  { id: 'interesse', label: 'Interesse', icon: Sparkles },
  { id: 'pre-venda', label: 'Pré-venda', icon: ShoppingBag },
];

type ReportState =
  | { status: 'loading'; tab: PeriodReportTab }
  | { status: 'error'; tab: PeriodReportTab }
  | { [K in PeriodReportTab]: { status: 'ready'; tab: K; period: Period; data: ReportByTab[K] } }[PeriodReportTab];

type PreSaleState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; data: PreSaleSummaryItem[] };

function isArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/** Confere o shape mínimo de cada relatório antes de renderizar (LOJA-08). */
function hasReportShape(tab: PeriodReportTab, data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const report = data as Record<string, unknown>;
  if (tab === 'vendas') return isArray(report.items) && typeof report.totalAmount === 'number';
  if (tab === 'estoque') return isArray(report.items) && typeof report.summary === 'object' && report.summary !== null;
  return isArray(report.items) && typeof report.byStatus === 'object' && report.byStatus !== null;
}

export default function RelatoriosPage() {
  const [today] = useState(() => new Date());
  const presets = useMemo(() => getPeriodPresets(today), [today]);
  const yearPreset = presets.find((preset) => preset.id === 'este-ano')!;

  const [activeTab, setActiveTab] = useState<ReportTab>('vendas');
  const [draftPeriod, setDraftPeriod] = useState<Period>(() => ({ start: presets[0].start, end: presets[0].end }));
  const [appliedPeriod, setAppliedPeriod] = useState<Period>(() => ({ start: presets[0].start, end: presets[0].end }));
  const [report, setReport] = useState<ReportState>({ status: 'loading', tab: 'vendas' });
  const [preSale, setPreSale] = useState<PreSaleState>({ status: 'idle' });
  const [exporting, setExporting] = useState(false);
  const requestRef = useRef(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const loadReport = useCallback(async (tab: PeriodReportTab, period: Period) => {
    const requestId = ++requestRef.current;
    setReport({ status: 'loading', tab });
    try {
      const query = `startDate=${encodeURIComponent(period.start)}&endDate=${encodeURIComponent(period.end)}`;
      const response = await apiFetch(`/api/shop/admin/reports/${REPORT_ENDPOINTS[tab]}?${query}`);
      const payload = (await response.json()) as { success?: boolean; data?: unknown };
      if (!response.ok || !payload.success || !hasReportShape(tab, payload.data)) {
        throw new Error('Falha ao carregar relatório');
      }
      if (requestId !== requestRef.current) return;
      setReport({ status: 'ready', tab, period, data: payload.data } as ReportState);
    } catch (error) {
      if (requestId !== requestRef.current) return;
      console.error('Erro ao carregar relatório:', error);
      setReport({ status: 'error', tab });
    }
  }, []);

  const loadPreSale = useCallback(async () => {
    setPreSale({ status: 'loading' });
    try {
      const response = await apiFetch('/api/shop/admin/orders/pre-venda/summary');
      if (!response.ok) throw new Error('Falha ao carregar relatório de pré-venda');
      const payload = (await response.json()) as { data?: PreSaleSummaryItem[] };
      if (!Array.isArray(payload.data)) throw new Error('Resposta inválida do relatório de pré-venda');
      setPreSale({ status: 'ready', data: payload.data });
    } catch (error) {
      console.error('Erro ao carregar relatório de pré-venda:', error);
      setPreSale({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'pre-venda') void loadReport(activeTab, appliedPeriod);
  }, [activeTab, appliedPeriod, loadReport]);

  useEffect(() => {
    if (activeTab === 'pre-venda' && preSale.status === 'idle') void loadPreSale();
  }, [activeTab, preSale.status, loadPreSale]);

  const applyPeriod = (period: Period) => {
    setDraftPeriod(period);
    setAppliedPeriod(period);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const moves: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, Home: -index, End: TABS.length - 1 - index };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (index + moves[event.key] + TABS.length) % TABS.length;
    setActiveTab(TABS[next].id);
    tabRefs.current[next]?.focus();
  };

  /** O que está na tela agora e pode virar planilha; nulo enquanto carrega ou com erro. */
  const exportable: EntradaExportacao | null =
    activeTab === 'pre-venda'
      ? preSale.status === 'ready'
        ? { tab: 'pre-venda', data: preSale.data }
        : null
      : report.status === 'ready' && report.tab === activeTab
        ? ({ tab: report.tab, period: report.period, data: report.data } as EntradaExportacao)
        : null;

  const exportExcel = async () => {
    if (!exportable) return;
    setExporting(true);
    try {
      await baixarRelatorioExcel(exportable);
    } catch (error) {
      console.error('Erro ao gerar o Excel do relatório:', error);
      toast.error('Não foi possível gerar o arquivo Excel. Tente de novo.');
    } finally {
      setExporting(false);
    }
  };

  const offerWholeYear = appliedPeriod.start !== yearPreset.start || appliedPeriod.end !== yearPreset.end;
  const wholeYearAction = offerWholeYear ? (
    <button type="button" onClick={() => applyPeriod({ start: yearPreset.start, end: yearPreset.end })} className="btn-admin btn-admin-secondary btn-admin-sm">
      Ver o ano todo
    </button>
  ) : undefined;

  const renderPeriodReport = () => {
    if (activeTab === 'pre-venda') return null;
    if (report.tab !== activeTab || report.status === 'loading') return <ReportSkeleton />;
    if (report.status === 'error') {
      return (
        <ReportError
          title="Não foi possível carregar o relatório"
          message="Confira a conexão e tente de novo. Os dados não foram alterados."
          onRetry={() => void loadReport(activeTab, appliedPeriod)}
        />
      );
    }

    const periodText = describePeriod(report.period);
    if (report.tab === 'vendas') {
      const data: SalesReport = report.data;
      if (data.totalOrders === 0 && data.items.length === 0) {
        return <ReportEmpty icon={TrendingUp} title="Nenhuma venda no período" description={`Nenhum pedido foi pago ou retirado no período (${periodText}).`} action={wholeYearAction} />;
      }
      return <SalesReportView report={data} />;
    }
    if (report.tab === 'estoque') {
      const data: InventoryReport = report.data;
      if (data.items.length === 0) {
        return <ReportEmpty icon={Package} title="Nenhum produto em estoque" description="Cadastre produtos e variantes para acompanhar a movimentação do estoque." />;
      }
      return <InventoryReportView report={data} />;
    }
    const data: InterestReport = report.data;
    if (data.totalRequests === 0) {
      return (
        <ReportEmpty
          icon={Sparkles}
          title="Nenhuma solicitação de interesse no período"
          description={`Nenhum responsável pediu aviso de produto sem estoque no período (${periodText}).`}
          action={wholeYearAction}
        />
      );
    }
    return <InterestReportView report={data} />;
  };

  const renderPreSale = () => {
    if (preSale.status === 'error') {
      return <ReportError title="Pré-venda indisponível" message={PRE_SALE_ERROR_MESSAGE} onRetry={() => void loadPreSale()} />;
    }
    if (preSale.status !== 'ready') return <ReportSkeleton />;
    if (preSale.data.length === 0) {
      return <ReportEmpty icon={ShoppingBag} title="Nenhuma demanda de pré-venda" description="Quando houver pedidos de pré-venda, as peças por etapa aparecem aqui." />;
    }
    return <PreSaleReportView items={preSale.data} />;
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-800">Relatórios</h1>
          <p className="mt-1 text-slate-500">Vendas, estoque e demanda da loja de uniformes</p>
        </div>
        <button
          type="button"
          onClick={() => void exportExcel()}
          disabled={!exportable || exporting}
          aria-busy={exporting}
          title="Baixar o relatório desta aba em planilha do Excel (.xlsx)"
          className="btn-admin h-10 shrink-0 self-start border border-slate-200 bg-white text-sm text-slate-700 shadow-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A3D154]/40 disabled:cursor-not-allowed disabled:opacity-50 sm:self-auto"
        >
          {exporting ? (
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-slate-400" />
          ) : (
            <FileSpreadsheet aria-hidden="true" className="h-4 w-4 text-[#5a7a1f]" />
          )}
          {exporting ? 'Gerando arquivo…' : 'Exportar Excel'}
        </button>
      </header>

      <div role="tablist" aria-label="Relatórios" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.map((tab, index) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              ref={(element) => { tabRefs.current[index] = element; }}
              id={`aba-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="painel-relatorio"
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-2.5 py-3 sm:px-4 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#A3D154]/40 ${
                active ? 'border-[#A3D154] text-slate-900' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
              }`}
            >
              <tab.icon aria-hidden="true" className={`hidden h-4 w-4 sm:block ${active ? 'text-[#5a7a1f]' : ''}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id="painel-relatorio" aria-labelledby={`aba-${activeTab}`} className="space-y-6">
        {activeTab === 'pre-venda' ? (
          <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600 shadow-sm">
            <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <p>
              A pré-venda mostra <span className="font-medium text-slate-800">todos os pedidos de pré-venda</span>, sem filtro de período, para acompanhar
              o que falta pagar e entregar.
            </p>
          </div>
        ) : (
          <PeriodFilter draft={draftPeriod} applied={appliedPeriod} presets={presets} onDraftChange={setDraftPeriod} onApply={applyPeriod} />
        )}

        {activeTab === 'pre-venda' ? renderPreSale() : renderPeriodReport()}
      </div>
    </div>
  );
}
