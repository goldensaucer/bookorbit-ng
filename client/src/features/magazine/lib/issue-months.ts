import { issuePeriodMonth, issuePeriodOf, type IssueMonths, type IssuePeriod } from '@bookorbit/types'

export interface IssueMonthYear {
  year: number
  count: number
}

export interface IssueMonthCell {
  /** 1 to 12. */
  month: number
  period: IssuePeriod
  count: number
}

function datedMonths(issueMonths: IssueMonths) {
  return issueMonths.months.filter(({ count }) => count > 0)
}

/** The years of a run that hold issues, oldest first, with how many each holds. */
export function issueMonthYears(issueMonths: IssueMonths): IssueMonthYear[] {
  const counts = new Map<number, number>()
  for (const { year, count } of datedMonths(issueMonths)) counts.set(year, (counts.get(year) ?? 0) + count)
  return [...counts].map(([year, count]) => ({ year, count })).sort((a, b) => a.year - b.year)
}

/** The twelve months of one year, each with its issues: none for a month the run skips. */
export function issueMonthsOfYear(issueMonths: IssueMonths, year: number): IssueMonthCell[] {
  const counts = new Map(datedMonths(issueMonths).flatMap((entry) => (entry.year === year ? [[entry.month, entry.count] as const] : [])))
  return Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    period: issuePeriodOf(year, index + 1),
    count: counts.get(index + 1) ?? 0,
  }))
}

/**
 * The month a year opens on: the month in view where that year has it, so a reader can follow one
 * month back through the years, else the month of that year nearest to it that holds issues.
 */
export function issuePeriodForYear(issueMonths: IssueMonths, year: number, current: IssuePeriod | null): IssuePeriod | null {
  const held = issueMonthsOfYear(issueMonths, year).filter((cell) => cell.count > 0)
  if (held.length === 0) return null
  const wanted = issuePeriodMonth(current)?.month ?? 12
  return held.reduce((best, cell) => (Math.abs(cell.month - wanted) < Math.abs(best.month - wanted) ? cell : best)).period
}

/** The months with issues on either side of one. The undated issues stand outside the run and have none. */
export function neighbouringIssuePeriods(
  issueMonths: IssueMonths,
  period: IssuePeriod | null,
): { older: IssuePeriod | null; newer: IssuePeriod | null } {
  const at = issuePeriodMonth(period)
  if (!at) return { older: null, newer: null }
  const periods = datedMonths(issueMonths)
    .map(({ year, month }) => issuePeriodOf(year, month))
    .sort()
  const here = issuePeriodOf(at.year, at.month)
  return {
    older: periods.filter((candidate) => candidate < here).at(-1) ?? null,
    newer: periods.find((candidate) => candidate > here) ?? null,
  }
}
