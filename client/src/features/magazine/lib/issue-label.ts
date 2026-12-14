import type { InjectionKey, Ref } from 'vue'
import type { MagazineIssue } from '@bookorbit/types'
import { formatDate } from '@/i18n/formatters'

/** Set by a newspaper's own page, where each card names its weekday. */
export const ISSUE_WEEKDAY_LABELS_KEY: InjectionKey<Ref<boolean>> = Symbol('issue-weekday-labels')

const MONTH_NAMES = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/g

/** "Nov-Dec 2026" for a cover badge: the issue's label with its month names shortened. */
export function shortIssueLabel(issue: Pick<MagazineIssue, 'label'> | null | undefined): string | null {
  const label = issue?.label?.trim()
  if (!label) return null
  return label.replace(MONTH_NAMES, (month) => month.slice(0, 3))
}

/**
 * The issue as a newspaper's own page shows it: a single day's label led by its weekday, as
 * "Sat 8 November 2025". Any other issue comes back as it is.
 */
export function withWeekdayLabel<T extends Pick<MagazineIssue, 'label' | 'issueDate' | 'precision' | 'issueEndDate'>>(
  issue: T | null | undefined,
): T | null | undefined {
  const label = issue?.label?.trim()
  if (!issue || !label || !issue.issueDate || issue.precision !== 'day' || issue.issueEndDate) return issue
  const day = new Date(`${issue.issueDate}T00:00:00Z`)
  if (Number.isNaN(day.getTime())) return issue
  return { ...issue, label: `${formatDate(day, { weekday: 'short', timeZone: 'UTC' })} ${label}` }
}

/** "Harvard Business Review · November-December 2026" for one-line labels, or the bare name. */
export function magazineNameWithIssue(name: string, issue: Pick<MagazineIssue, 'label'> | null | undefined): string {
  const label = issue?.label?.trim()
  return label ? `${name} · ${label}` : name
}

/**
 * The series number a generated cover prints. An issue's index is a date sort key such as
 * 2026.1100, which reads as a number on a cover; the title already names the issue.
 */
export function coverSeriesIndex<T>(seriesIndex: T, issue: MagazineIssue | null | undefined): T | null {
  return issue ? null : seriesIndex
}
