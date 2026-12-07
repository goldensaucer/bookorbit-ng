import type { BookCard } from '@bookorbit/types'

export type IssueYearSection = {
  key: string
  /** Null for issues that name no date. */
  year: number | null
  books: BookCard[]
}

/** The year an issue came out: its own date first, then the book's published year. */
export function issueYear(book: Pick<BookCard, 'magazineIssue' | 'publishedYear'>): number | null {
  const issueDate = book.magazineIssue?.issueDate
  const year = issueDate ? Number.parseInt(issueDate.slice(0, 4), 10) : Number.NaN
  if (Number.isFinite(year)) return year
  return book.publishedYear ?? null
}

/**
 * Splits issues, in the order given, into runs that share a year, so either sort direction keeps
 * its order. An undated issue between two issues of one year belongs to that year; anywhere else
 * it stays undated rather than be filed under a guess.
 */
export function issueYearSections(books: readonly BookCard[]): IssueYearSection[] {
  const years = books.map(issueYear)
  const nextDated: (number | null)[] = []
  for (let index = years.length - 1, next: number | null = null; index >= 0; index--) {
    nextDated[index] = next
    next = years[index] ?? next
  }

  const sections: IssueYearSection[] = []
  let previousDated: number | null = null
  books.forEach((book, index) => {
    const ownYear = years[index] ?? null
    const year = ownYear ?? (previousDated !== null && previousDated === nextDated[index] ? previousDated : null)
    previousDated = ownYear ?? previousDated
    const current = sections.at(-1)
    if (current && current.year === year) {
      current.books.push(book)
    } else {
      sections.push({ key: `${year ?? 'undated'}-${sections.length}`, year, books: [book] })
    }
  })
  return sections
}
