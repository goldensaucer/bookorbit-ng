import { describe, expect, it } from 'vitest'
import type { IssueMonths } from '@bookorbit/types'

import { issueMonthsOfYear, issueMonthYears, issuePeriodForYear, neighbouringIssuePeriods } from './issue-months'

const run: IssueMonths = {
  months: [
    { year: 2023, month: 12, count: 20 },
    { year: 2024, month: 1, count: 0 },
    { year: 2024, month: 3, count: 26 },
    { year: 2024, month: 11, count: 25 },
    { year: 2025, month: 2, count: 24 },
  ],
  undated: 3,
}

describe('issueMonthYears', () => {
  it('lists the years that hold issues, oldest first, with their counts', () => {
    expect(issueMonthYears(run)).toEqual([
      { year: 2023, count: 20 },
      { year: 2024, count: 51 },
      { year: 2025, count: 24 },
    ])
  })

  it('has no years for a run of undated issues', () => {
    expect(issueMonthYears({ months: [], undated: 200 })).toEqual([])
  })
})

describe('issueMonthsOfYear', () => {
  it('gives all twelve months, with nothing in those the run skips', () => {
    const months = issueMonthsOfYear(run, 2024)

    expect(months).toHaveLength(12)
    expect(months[2]).toEqual({ month: 3, period: '2024-03', count: 26 })
    expect(months.filter((cell) => cell.count > 0).map((cell) => cell.period)).toEqual(['2024-03', '2024-11'])
  })
})

describe('issuePeriodForYear', () => {
  it('keeps the month in view where the year has it', () => {
    expect(issuePeriodForYear(run, 2024, '2025-03')).toBe('2024-03')
  })

  it('takes the nearest month with issues otherwise, the latest when no month is in view', () => {
    expect(issuePeriodForYear(run, 2024, '2025-02')).toBe('2024-03')
    expect(issuePeriodForYear(run, 2024, '2023-12')).toBe('2024-11')
    expect(issuePeriodForYear(run, 2024, 'undated')).toBe('2024-11')
    expect(issuePeriodForYear(run, 2024, null)).toBe('2024-11')
  })

  it('has none for a year without issues', () => {
    expect(issuePeriodForYear(run, 2019, '2024-03')).toBeNull()
  })
})

describe('neighbouringIssuePeriods', () => {
  it('steps to the months with issues on either side, across years and over empty months', () => {
    expect(neighbouringIssuePeriods(run, '2024-03')).toEqual({ older: '2023-12', newer: '2024-11' })
    expect(neighbouringIssuePeriods(run, '2024-06')).toEqual({ older: '2024-03', newer: '2024-11' })
  })

  it('stops at either end of the run', () => {
    expect(neighbouringIssuePeriods(run, '2023-12')).toEqual({ older: null, newer: '2024-03' })
    expect(neighbouringIssuePeriods(run, '2025-02')).toEqual({ older: '2024-11', newer: null })
  })

  it('has no neighbours for the undated issues', () => {
    expect(neighbouringIssuePeriods(run, 'undated')).toEqual({ older: null, newer: null })
    expect(neighbouringIssuePeriods(run, null)).toEqual({ older: null, newer: null })
  })
})
