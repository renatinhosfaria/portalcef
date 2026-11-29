import { describe, expect, it } from 'vitest';

import {
  compareSizes,
  countDays,
  describePeriod,
  formatCurrency,
  formatNumber,
  formatSigned,
  getInterestStatusLabel,
  getPeriodPresets,
  groupByProduct,
  isPeriodValid,
  sumBySize,
  toInputDate,
} from '../lib/relatorios';

describe('helpers dos relatórios', () => {
  it('formata a data local sem deslocar o dia pelo fuso UTC', () => {
    expect(toInputDate(new Date(2026, 10, 1, 0, 0))).toBe('2026-11-01');
    expect(toInputDate(new Date(2026, 10, 30, 23, 59))).toBe('2026-11-30');
  });

  it('gera atalhos de período a partir do dia atual', () => {
    const presets = getPeriodPresets(new Date(2026, 10, 29, 10));
    expect(presets.map(({ id, start, end }) => ({ id, start, end }))).toEqual([
      { id: 'este-mes', start: '2026-11-01', end: '2026-11-30' },
      { id: 'mes-passado', start: '2026-10-01', end: '2026-10-31' },
      { id: 'ultimos-30-dias', start: '2026-10-31', end: '2026-11-29' },
      { id: 'este-ano', start: '2026-01-01', end: '2026-12-31' },
    ]);
  });

  it('volta para dezembro do ano anterior no atalho de mês passado em janeiro', () => {
    const mesPassado = getPeriodPresets(new Date(2027, 0, 10)).find((preset) => preset.id === 'mes-passado');
    expect(mesPassado).toMatchObject({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('descreve o período em português', () => {
    expect(describePeriod({ start: '2026-11-01', end: '2026-11-30' })).toBe('1º a 30 de novembro de 2026');
    expect(describePeriod({ start: '2026-11-29', end: '2026-11-29' })).toBe('29 de novembro de 2026');
    expect(describePeriod({ start: '2026-10-15', end: '2026-11-14' })).toBe('15 de outubro a 14 de novembro de 2026');
    expect(describePeriod({ start: '2025-12-15', end: '2026-01-14' })).toBe('15 de dezembro de 2025 a 14 de janeiro de 2026');
  });

  it('conta os dias do período de forma inclusiva', () => {
    expect(countDays({ start: '2026-11-01', end: '2026-11-30' })).toBe(30);
    expect(countDays({ start: '2026-11-29', end: '2026-11-29' })).toBe(1);
    expect(countDays({ start: '2026-01-01', end: '2026-12-31' })).toBe(365);
  });

  it('valida o período', () => {
    expect(isPeriodValid({ start: '2026-11-01', end: '2026-11-30' })).toBe(true);
    expect(isPeriodValid({ start: '2026-11-29', end: '2026-11-29' })).toBe(true);
    expect(isPeriodValid({ start: '2026-12-01', end: '2026-11-30' })).toBe(false);
    expect(isPeriodValid({ start: '', end: '2026-11-30' })).toBe(false);
  });

  it('ordena tamanhos numéricos antes dos tamanhos em letra, na ordem da grade', () => {
    expect(['G', '2', '10', 'P', '04', 'M', 'GG', '1', 'PP', 'Único'].sort(compareSizes))
      .toEqual(['1', '2', '04', '10', 'PP', 'P', 'M', 'G', 'GG', 'Único']);
  });

  it('agrupa variantes por produto com tamanhos na ordem da grade', () => {
    const grupos = groupByProduct([
      { productId: 'p1', productName: 'Camiseta Polo', size: 'M', quantity: 2 },
      { productId: 'p2', productName: 'Moletom', size: '10', quantity: 1 },
      { productId: 'p1', productName: 'Camiseta Polo', size: '4', quantity: 3 },
    ]);
    expect(grupos.map((grupo) => ({ id: grupo.productId, tamanhos: grupo.variants.map((v) => v.size) }))).toEqual([
      { id: 'p1', tamanhos: ['4', 'M'] },
      { id: 'p2', tamanhos: ['10'] },
    ]);
  });

  it('soma por tamanho tratando "02" e "2" como o mesmo tamanho', () => {
    const itens = [
      { size: '02', quantity: 6 },
      { size: '2', quantity: 39 },
      { size: 'M', quantity: 4 },
      { size: '10', quantity: 1 },
    ];
    expect(sumBySize(itens, (item) => item.size, (item) => item.quantity)).toEqual([
      { size: '2', value: 45 },
      { size: '10', value: 1 },
      { size: 'M', value: 4 },
    ]);
  });

  it('formata dinheiro em centavos, números e variações com sinal', () => {
    expect(formatCurrency(133380).replace(/\s/g, ' ')).toBe('R$ 1.333,80');
    expect(formatNumber(1234)).toBe('1.234');
    expect(formatSigned(5)).toBe('+5');
    expect(formatSigned(-19)).toBe('−19');
    expect(formatSigned(0)).toBe('0');
  });

  it('traduz os status de interesse', () => {
    expect(getInterestStatusLabel('PENDENTE')).toBe('Pendentes');
    expect(getInterestStatusLabel('CONTATADO')).toBe('Contatados');
    expect(getInterestStatusLabel('OUTRO_STATUS')).toBe('Outro status');
  });
});
