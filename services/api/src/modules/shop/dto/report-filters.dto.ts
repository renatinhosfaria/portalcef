import { IsOptional, Matches } from "class-validator";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export class ReportFiltersDto {
  @IsOptional()
  @Matches(DATE_PATTERN, { message: "startDate deve usar YYYY-MM-DD" })
  startDate?: string;

  @IsOptional()
  @Matches(DATE_PATTERN, { message: "endDate deve usar YYYY-MM-DD" })
  endDate?: string;
}

function parseDate(value: string): Date {
  if (!DATE_PATTERN.test(value)) throw new Error("Data inválida");
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error("Data inválida");
  }
  date.setHours(0, 0, 0, 0);
  return date;
}

export function getReportDateRange(filters: ReportFiltersDto = {}): { start: Date; end: Date } {
  const now = new Date();
  const defaultStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const defaultEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const start = filters.startDate ? parseDate(filters.startDate) : defaultStart;
  const endInclusive = filters.endDate ? parseDate(filters.endDate) : new Date(defaultEnd.getTime() - 86400000);
  if (start > endInclusive) throw new Error("startDate deve ser anterior ou igual a endDate");
  const end = new Date(endInclusive);
  end.setDate(end.getDate() + 1);
  return { start, end };
}
