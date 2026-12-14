export type SeriesEditTarget = {
  /** The books the editor steps through, in the page's order. */
  ids: number[]
  /** The book it opens at. */
  openAt: number
}

/**
 * Where "Edit metadata" on a title's page leads. A page that holds the whole title steps through
 * what it lists; one that holds a month of a long paper steps through the whole title when the
 * server gave it (`wholeTitle`), and opens at the month in view rather than at the far end of the run.
 */
export function seriesEditTarget(inView: readonly number[], wholeTitle: readonly number[] | null): SeriesEditTarget | null {
  if (!wholeTitle) return inView.length > 0 ? { ids: [...inView], openAt: inView[0]! } : null
  if (wholeTitle.length === 0) return null
  const known = new Set(wholeTitle)
  return { ids: [...wholeTitle], openAt: inView.find((id) => known.has(id)) ?? wholeTitle[0]! }
}
