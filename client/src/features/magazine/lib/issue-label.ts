import type { MagazineIssue } from '@bookorbit/types'

const MONTH_NAMES = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/g

/** "Nov-Dec 2026" for a cover badge: the issue's label with its month names shortened. */
export function shortIssueLabel(issue: Pick<MagazineIssue, 'label'> | null | undefined): string | null {
  const label = issue?.label?.trim()
  if (!label) return null
  return label.replace(MONTH_NAMES, (month) => month.slice(0, 3))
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

/**
 * A collapsed series lists its cover books oldest first. A magazine leads with its newest
 * issue instead, which the server reports apart because the oldest few are all it sends.
 */
export function newestIssueFirst(coverBookIds: readonly number[], latestBookId: number | null | undefined): number[] {
  const newestFirst = [...coverBookIds].reverse()
  if (latestBookId == null || latestBookId <= 0) return newestFirst
  return [latestBookId, ...newestFirst.filter((bookId) => bookId !== latestBookId)]
}
