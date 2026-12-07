import { describe, expect, it } from 'vitest'
import type { MagazineIssueGap } from '@bookorbit/types'

import { issueGapLabel, issueGapsByYear } from './issue-gaps'

const t = (key: string, values?: Record<string, unknown>) => `${key}:${JSON.stringify(values)}`

function gap(year: number | null, firstLabel: string, lastLabel = firstLabel, count = 1): MagazineIssueGap {
  return { year, count, firstLabel, lastLabel }
}

describe('issueGapLabel', () => {
  it('names one issue alone and a stretch by its ends', () => {
    expect(issueGapLabel(t, gap(1997, 'April 1997'))).toBe('April 1997')
    expect(issueGapLabel(t, gap(null, 'Vol. 100', 'Vol. 267', 168))).toBe('series.issueGaps.stretch:{"first":"Vol. 100","last":"Vol. 267"}')
  })
})

describe('issueGapsByYear', () => {
  it('collects dated stretches by year and leaves numbered ones out', () => {
    const april = gap(1997, 'April 1997')
    const june = gap(1997, 'June 1997', 'July 1997', 2)
    const march = gap(1998, 'March 1998')

    expect([...issueGapsByYear([april, gap(null, '#3'), june, march])]).toEqual([
      [1997, [april, june]],
      [1998, [march]],
    ])
    expect(issueGapsByYear(null).size).toBe(0)
  })
})
