'use client';

import { CalendarRange } from 'lucide-react';

import {
  countDays,
  describePeriod,
  isPeriodValid,
  pluralize,
  type Period,
  type PeriodPreset,
} from '../../lib/relatorios';

interface PeriodFilterProps {
  draft: Period;
  applied: Period;
  presets: PeriodPreset[];
  onDraftChange: (period: Period) => void;
  /** Aplica o período e também o leva para os campos de data. */
  onApply: (period: Period) => void;
}

export function PeriodFilter({ draft, applied, presets, onDraftChange, onApply }: PeriodFilterProps) {
  const valid = isPeriodValid(draft);
  const draftIsApplied = draft.start === applied.start && draft.end === applied.end;

  return (
    <form
      className="admin-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onApply({ ...draft });
      }}
    >
      <div className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#A3D154]/15 text-[#5a7a1f]">
            <CalendarRange aria-hidden="true" className="h-5 w-5" />
          </div>
          <div aria-live="polite">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Período do relatório</p>
            <p className="text-base font-semibold tracking-tight text-slate-800">
              {describePeriod(applied)}
              <span className="ml-2 text-sm font-normal text-slate-400">{pluralize(countDays(applied), 'dia', 'dias')}</span>
            </p>
          </div>
        </div>

        <div role="group" aria-label="Atalhos de período" className="grid grid-cols-2 gap-0.5 rounded-lg bg-slate-100 p-0.5 sm:inline-flex sm:self-start lg:self-auto">
          {presets.map((preset) => {
            const active = draftIsApplied && preset.start === applied.start && preset.end === applied.end;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => onApply({ start: preset.start, end: preset.end })}
                className={`h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A3D154]/40 ${
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
        <label className="flex items-center gap-2 text-sm text-slate-500">
          Data inicial
          <input
            type="date"
            value={draft.start}
            max={draft.end || undefined}
            onChange={(event) => onDraftChange({ ...draft, start: event.target.value })}
            aria-invalid={!valid}
            className="form-input h-9 w-[10.5rem] text-sm text-slate-700 tabular-nums"
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-500">
          Data final
          <input
            type="date"
            value={draft.end}
            min={draft.start || undefined}
            onChange={(event) => onDraftChange({ ...draft, end: event.target.value })}
            aria-invalid={!valid}
            className="form-input h-9 w-[10.5rem] text-sm text-slate-700 tabular-nums"
          />
        </label>
        <button
          type="submit"
          disabled={!valid}
          className="btn-admin btn-admin-primary h-9 text-sm disabled:cursor-not-allowed disabled:opacity-50"
        >
          Aplicar período
        </button>
      </div>

      {!valid && (
        <p role="alert" className="border-t border-red-100 bg-red-50 px-5 py-2.5 text-sm text-red-700">
          A data inicial precisa ser anterior ou igual à data final.
        </p>
      )}
    </form>
  );
}
