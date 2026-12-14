import { describe, expect, it } from 'vitest'
import type { BookCard, MagazineIssue, MagazineIssueCoverReading, MagazineIssueSuggestion } from '@bookorbit/types'
import { acceptedIssue, isUnchangedReading, printedWords } from './issue-suggestions'

const volume: MagazineIssue = {
  issueDate: null,
  precision: null,
  issueNumber: null,
  issueVolume: '268',
  kind: 'regular',
  label: 'Vol. 268',
  source: 'path',
}

function suggestion(reading: MagazineIssueCoverReading, issue: MagazineIssue | null = volume): MagazineIssueSuggestion {
  const book = { id: 28, title: 'Nintendo Power - Vol. 268', publishedYear: null, magazineIssue: issue } as unknown as BookCard
  return { book, reading, readAt: '2026-12-08T09:00:00.000Z' }
}

describe('acceptedIssue', () => {
  it('fills in the date and its label, as the issue editor would, and keeps the volume the cover did not print', () => {
    const accepted = acceptedIssue(
      suggestion({
        printed: { date: 'NOV/DEC 2020', number: null, volume: null, kind: null },
        issue: {
          issueDate: '2020-11-01',
          precision: 'month',
          issueNumber: null,
          issueVolume: null,
          kind: 'regular',
          label: 'November-December 2020',
          issueEndDate: '2020-12-01',
        },
      }),
    )

    expect(accepted).toEqual({
      input: {
        issueDate: '2020-11-01',
        precision: 'month',
        issueNumber: null,
        issueVolume: '268',
        kind: 'regular',
        label: null,
        issueEndDate: '2020-12-01',
        issueNumberEnd: null,
      },
      label: 'November-December 2020 Vol. 268',
    })
  })

  it('takes a number the cover printed and names the issue by its facts', () => {
    const accepted = acceptedIssue(
      suggestion({
        printed: { date: null, number: '5', volume: null, kind: 'Special Edition' },
        issue: { issueDate: null, precision: null, issueNumber: '5', issueVolume: null, kind: 'special', label: '#5' },
      }),
    )

    expect(accepted).toEqual({
      input: {
        issueDate: null,
        precision: null,
        issueNumber: '5',
        issueVolume: '268',
        kind: 'special',
        label: null,
        issueEndDate: null,
        issueNumberEnd: null,
      },
      label: 'Vol. 268 No. 5',
    })
  })

  it('has nothing to accept from a cover that gave no date or number', () => {
    const blank = suggestion({ printed: { date: null, number: null, volume: null, kind: 'Annual' }, issue: null })
    expect(acceptedIssue(blank)).toBeNull()
    expect(isUnchangedReading(blank)).toBe(false)
  })

  it('dates the volume when the cover prints the same figure as its number', () => {
    const accepted = acceptedIssue(
      suggestion({
        printed: { date: 'JAN/FEB 2012', number: '268', volume: null, kind: null },
        issue: {
          issueDate: '2012-01-01',
          precision: 'month',
          issueNumber: '268',
          issueVolume: null,
          kind: 'regular',
          label: 'January-February 2012 #268',
          issueEndDate: '2012-02-01',
        },
      }),
    )

    expect(accepted).toEqual({
      input: {
        issueDate: '2012-01-01',
        precision: 'month',
        issueNumber: null,
        issueVolume: '268',
        kind: 'regular',
        label: null,
        issueEndDate: '2012-02-01',
        issueNumberEnd: null,
      },
      label: 'January-February 2012 Vol. 268',
    })
  })

  it('has nothing to accept from a cover that only repeats what the issue holds', () => {
    const repeated = suggestion({
      printed: { date: null, number: '268', volume: null, kind: null },
      issue: { issueDate: null, precision: null, issueNumber: '268', issueVolume: null, kind: 'regular', label: '#268' },
    })

    expect(acceptedIssue(repeated)).toBeNull()
    expect(isUnchangedReading(repeated)).toBe(true)
  })
})

describe('printedWords', () => {
  it('lists what the cover printed in the editor order', () => {
    expect(printedWords({ date: 'MARCH 1991', number: null, volume: 'Volume 3', kind: 'Special' })).toEqual(['MARCH 1991', 'Volume 3', 'Special'])
  })
})
