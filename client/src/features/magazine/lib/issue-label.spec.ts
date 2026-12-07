import { describe, expect, it } from 'vitest'

import { coverSeriesIndex, magazineNameWithIssue, shortIssueLabel } from './issue-label'

describe('shortIssueLabel', () => {
  it.each([
    ['November-December 2026', 'Nov-Dec 2026'],
    ['16 March 2024', '16 Mar 2024'],
    ['June 2024 #142', 'Jun 2024 #142'],
    ['Winter 2023-24', 'Winter 2023-24'],
    ['Week 12, 2024', 'Week 12, 2024'],
    ['#142', '#142'],
  ])('shortens "%s" to "%s"', (label, expected) => {
    expect(shortIssueLabel({ label })).toBe(expected)
  })

  it('has nothing to show without a label', () => {
    expect(shortIssueLabel({ label: null })).toBeNull()
    expect(shortIssueLabel(null)).toBeNull()
  })
})

describe('magazineNameWithIssue', () => {
  it('joins the magazine and the issue, or keeps the bare name', () => {
    expect(magazineNameWithIssue('Wired', { label: 'March 2024' })).toBe('Wired · March 2024')
    expect(magazineNameWithIssue('Wired', { label: null })).toBe('Wired')
  })
})

describe('coverSeriesIndex', () => {
  it('keeps the number of an ordinary series book and drops the date key of an issue', () => {
    expect(coverSeriesIndex('3', null)).toBe('3')
    expect(
      coverSeriesIndex('2026.1100', {
        issueDate: '2026-11-01',
        precision: 'month',
        issueNumber: null,
        issueVolume: null,
        kind: 'regular',
        label: 'November-December 2026',
        source: 'path',
      }),
    ).toBeNull()
  })
})
