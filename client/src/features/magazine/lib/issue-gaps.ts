import type { MagazineIssueGap } from '@bookorbit/types'

type Translate = (key: string, values?: Record<string, unknown>) => string

/** "April 1997" for one issue, "Vol. 100 to Vol. 267" for a stretch. */
export function issueGapLabel(t: Translate, gap: MagazineIssueGap): string {
  return gap.firstLabel === gap.lastLabel ? gap.firstLabel : t('series.issueGaps.stretch', { first: gap.firstLabel, last: gap.lastLabel })
}

/** Dated stretches by the year they fall in, for the year headings; a numbered run's have no year. */
export function issueGapsByYear(gaps: readonly MagazineIssueGap[] | null | undefined): Map<number, MagazineIssueGap[]> {
  const byYear = new Map<number, MagazineIssueGap[]>()
  for (const gap of gaps ?? []) {
    if (gap.year === null) continue
    byYear.set(gap.year, [...(byYear.get(gap.year) ?? []), gap])
  }
  return byYear
}
