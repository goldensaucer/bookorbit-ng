import { describe, expect, it } from 'vitest'
import type { BookCard, MagazineIssue } from '@bookorbit/types'

import { issueJumpYears, issueYear, issueYearSections, issueYearSectionsFromRuns, withoutIssueAt } from './issue-years'

function issue(id: number, issueDate: string | null, publishedYear: number | null = null): BookCard {
  const magazineIssue: MagazineIssue | null = issueDate
    ? { issueDate, precision: 'month', issueNumber: null, issueVolume: null, kind: 'regular', label: issueDate, source: 'path' }
    : null
  return { id, magazineIssue, publishedYear } as BookCard
}

describe('issueYear', () => {
  it('reads the issue date, then the published year', () => {
    expect(issueYear(issue(1, '1997-12-01', 1996))).toBe(1997)
    expect(issueYear(issue(2, null, 2004))).toBe(2004)
    expect(issueYear(issue(3, null))).toBeNull()
  })
})

describe('issueYearSections', () => {
  it('groups runs of one year in the order given, newest first or oldest first', () => {
    const books = [issue(1, null), issue(2, '1997-12-01'), issue(3, '1997-01-01'), issue(4, '1996-12-01')]

    expect(issueYearSections(books).map((section) => [section.year, section.books.map((book) => book.id)])).toEqual([
      [null, [1]],
      [1997, [2, 3]],
      [1996, [4]],
    ])
    expect(issueYearSections([...books].reverse()).map((section) => section.year)).toEqual([1996, 1997, null])
  })

  it('files an undated issue under the year on both sides of it, and nowhere else', () => {
    const books = [
      issue(1, null),
      issue(2, '1997-02-01'),
      issue(3, null),
      issue(4, '1996-12-01'),
      issue(5, null),
      issue(6, null),
      issue(7, '1996-10-01'),
      issue(8, null),
    ]
    const sectionsOf = (list: BookCard[]) => issueYearSections(list).map((section) => [section.year, section.books.map((book) => book.id)])

    expect(sectionsOf(books)).toEqual([
      [null, [1]],
      [1997, [2]],
      [null, [3]],
      [1996, [4, 5, 6, 7]],
      [null, [8]],
    ])
    expect(sectionsOf([...books].reverse())).toEqual([
      [null, [8]],
      [1996, [7, 6, 5, 4]],
      [null, [3]],
      [1997, [2]],
      [null, [1]],
    ])
  })

  it('keeps keys unique when a year comes back after another', () => {
    const sections = issueYearSections([issue(1, '2020-01-01'), issue(2, '2019-01-01'), issue(3, '2020-06-01')])

    expect(new Set(sections.map((section) => section.key)).size).toBe(3)
  })
})

describe('issueYearSectionsFromRuns', () => {
  it('cuts the loaded issues by runs over the whole listing, leaving out years not loaded yet', () => {
    const books = [issue(1, null), issue(2, '1997-02-01'), issue(3, '1997-01-01')]
    const runs = [
      { year: 1997, start: 0, count: 4 },
      { year: 1996, start: 4, count: 9 },
    ]

    expect(issueYearSectionsFromRuns(books, runs).map((section) => [section.year, section.start, section.books.map((book) => book.id)])).toEqual([
      [1997, 0, [1, 2, 3]],
    ])
  })
})

describe('issueJumpYears', () => {
  it('offers each dated year once, in listing order, only when there are three or more', () => {
    const runs = [
      { year: 2026, start: 0, count: 2 },
      { year: null, start: 2, count: 1 },
      { year: 2025, start: 3, count: 4 },
      { year: 2026, start: 7, count: 1 },
      { year: 2024, start: 8, count: 3 },
    ]

    expect(issueJumpYears(runs)).toEqual([2026, 2025, 2024])
    expect(issueJumpYears(runs.slice(0, 4))).toEqual([])
    expect(issueJumpYears(null)).toEqual([])
  })
})

describe('withoutIssueAt', () => {
  const runs = [
    { year: 2026, start: 0, count: 2 },
    { year: 2025, start: 2, count: 1 },
    { year: 2026, start: 3, count: 2 },
  ]

  it('shrinks the run that held the issue and moves the later ones up', () => {
    expect(withoutIssueAt(runs, 1)).toEqual([
      { year: 2026, start: 0, count: 1 },
      { year: 2025, start: 1, count: 1 },
      { year: 2026, start: 2, count: 2 },
    ])
  })

  it('drops an emptied run and joins the runs it separated', () => {
    expect(withoutIssueAt(runs, 2)).toEqual([{ year: 2026, start: 0, count: 4 }])
  })

  it('leaves the runs alone for an issue past their end', () => {
    expect(withoutIssueAt(runs, 9)).toEqual(runs)
  })
})
