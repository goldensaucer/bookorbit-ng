import { issueYearRuns, type BookCard, type IssueYearRun } from '@bookorbit/types'

export type IssueYearSection = {
  key: string
  /** Null for issues that name no date. */
  year: number | null
  /** Position of the section's first issue in the list it came from. */
  start: number
  books: BookCard[]
}

/** The year an issue came out: its own date first, then the book's published year. */
export function issueYear(book: Pick<BookCard, 'magazineIssue' | 'publishedYear'>): number | null {
  const issueDate = book.magazineIssue?.issueDate
  const year = issueDate ? Number.parseInt(issueDate.slice(0, 4), 10) : Number.NaN
  if (Number.isFinite(year)) return year
  return book.publishedYear ?? null
}

/** Splits issues, in the order given, into runs that share a year (see `issueYearRuns`). */
export function issueYearSections(books: readonly BookCard[]): IssueYearSection[] {
  return issueYearRuns(books.map(issueYear)).map((run, index) => ({
    key: `${run.year ?? 'undated'}-${index}`,
    year: run.year,
    start: run.start,
    books: books.slice(run.start, run.start + run.count),
  }))
}

/**
 * Sections for loaded issues cut from the server's runs, which cover the whole listing: each keeps
 * its full count, and the last one shows only the issues loaded so far.
 */
export function issueYearSectionsFromRuns(books: readonly BookCard[], runs: readonly IssueYearRun[]): IssueYearSection[] {
  return runs
    .filter((run) => run.start < books.length)
    .map((run, index) => ({
      key: `${run.year ?? 'undated'}-${index}`,
      year: run.year,
      start: run.start,
      books: books.slice(run.start, run.start + run.count),
    }))
}

/** The years worth a jump bar: each dated year once, in listing order, when there are enough to pick from. */
export function issueJumpYears(runs: readonly IssueYearRun[] | null, minimum = 3): number[] {
  const years = [...new Set((runs ?? []).flatMap((run) => (run.year === null ? [] : [run.year])))]
  return years.length >= minimum ? years : []
}

/** The runs once the issue at `index` has left the listing, such as after a delete. */
export function withoutIssueAt(runs: readonly IssueYearRun[], index: number): IssueYearRun[] {
  const merged: IssueYearRun[] = []
  for (const run of runs) {
    const end = run.start + run.count
    const shifted =
      index >= end ? run : index < run.start ? { ...run, start: run.start - 1 } : run.count > 1 ? { ...run, count: run.count - 1 } : null
    if (!shifted) continue
    const previous = merged.at(-1)
    if (previous && previous.year === shifted.year) merged[merged.length - 1] = { ...previous, count: previous.count + shifted.count }
    else merged.push(shifted)
  }
  return merged
}
