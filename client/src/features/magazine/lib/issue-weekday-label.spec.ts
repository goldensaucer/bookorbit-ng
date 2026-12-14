import { describe, expect, it } from 'vitest'

import { shortIssueLabel, withWeekdayLabel } from './issue-label'

describe('withWeekdayLabel', () => {
  const saturday = { issueDate: '2025-11-08', precision: 'day' as const, label: '8 November 2025', issueEndDate: null }

  it("leads a single day's label with its weekday", () => {
    expect(withWeekdayLabel(saturday)?.label).toBe('Sat 8 November 2025')
    expect(shortIssueLabel(withWeekdayLabel(saturday))).toBe('Sat 8 Nov 2025')
  })

  it('reads the weekday from the date itself, whatever the time zone of the browser', () => {
    expect(withWeekdayLabel({ ...saturday, issueDate: '2025-11-09', label: '9 November 2025' })?.label).toBe('Sun 9 November 2025')
    expect(withWeekdayLabel({ ...saturday, issueDate: '2024-02-29', label: '29 February 2024' })?.label).toBe('Thu 29 February 2024')
  })

  it('keeps the other facts of the issue', () => {
    expect(withWeekdayLabel({ ...saturday, issueNumber: '11234' })).toMatchObject({ issueDate: '2025-11-08', issueNumber: '11234' })
  })

  it('leaves any other issue as it is', () => {
    const month = { issueDate: '2025-11-01', precision: 'month' as const, label: 'November 2025', issueEndDate: null }
    const week = { issueDate: '2025-11-03', precision: 'week' as const, label: 'Week 45, 2025', issueEndDate: null }
    const double = { ...saturday, label: '8-14 November 2025', issueEndDate: '2025-11-14' }
    const unlabelled = { ...saturday, label: null }
    const undated = { issueDate: null, precision: null, label: '#12', issueEndDate: null }

    for (const issue of [month, week, double, unlabelled, undated]) expect(withWeekdayLabel(issue)).toBe(issue)
    expect(withWeekdayLabel(null)).toBeNull()
    expect(withWeekdayLabel(undefined)).toBeUndefined()
  })
})
