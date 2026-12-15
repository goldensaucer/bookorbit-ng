import type { BookCard } from '@bookorbit/types'

export type FoldedScanBooks = {
  /** The page's cards after the arrivals: new cards first, then what it showed. */
  books: BookCard[]
  /** The cards that are new to the page. */
  added: BookCard[]
  /** How many books arrived that the page did not hold yet, whether as a card or inside one. */
  arrived: number
}

/** What says two cards are of one series: its id where both carry one, else its name as the listing folds it. */
function seriesKeys(book: Pick<BookCard, 'seriesId' | 'seriesName'>): string[] {
  const name = book.seriesName?.trim().toLowerCase()
  return [...(book.seriesId != null ? [`id:${book.seriesId}`] : []), ...(name ? [`name:${name}`] : [])]
}

/** The card a series' first arriving book becomes on a page that shows one card per series. */
function asSeriesCard(book: BookCard): BookCard {
  if (book.collapsedSeries) return book
  return {
    ...book,
    collapsedSeries: {
      bookCount: 1,
      readCount: 0,
      coverBookIds: [book.id],
      coverUpdatedAtByBookId: { [book.id]: book.updatedAt ?? book.addedAt },
      seriesLatestAddedAt: book.addedAt ?? null,
      firstVolumeBookId: book.id,
      latestVolumeBookId: book.id,
      firstUnreadBookId: book.id,
    },
  }
}

function withOneMore(card: BookCard, book: BookCard): BookCard {
  const series = asSeriesCard(card).collapsedSeries!
  const latest = series.seriesLatestAddedAt
  return {
    ...card,
    seriesId: card.seriesId ?? book.seriesId,
    collapsedSeries: {
      ...series,
      bookCount: series.bookCount + 1,
      seriesLatestAddedAt: latest && book.addedAt && latest >= book.addedAt ? latest : (book.addedAt ?? latest),
    },
  }
}

/**
 * Adds books a scan streamed in to a page that shows one card per series. A book of a series joins
 * that series' card, which counts one more, and the first book of a series the page does not show
 * becomes its card. A book without a series, or one the page already shows, is handled as on a flat
 * page. `counted` remembers the books already inside a card, so one that arrives again is not counted
 * twice. The card keeps its covers and its place: those settle when the page reads its rows again,
 * which it does shortly after (`useSettledScanCards`).
 *
 * `allShown` says the page holds every card of its listing. While some are still to load, a series the
 * page does not show may have its card among them, so its book is counted and becomes no card: a card
 * made here would stand beside the real one and count the arrivals alone. Reading the rows again shows
 * such a series at its place.
 */
export function foldScanBooks(shown: readonly BookCard[], arrivals: readonly BookCard[], counted: Set<number>, allShown = true): FoldedScanBooks {
  const books = [...shown]
  const added: BookCard[] = []
  const shownAt = new Map(books.map((book, index) => [book.id, index]))
  const addedAt = new Map<number, number>()
  const seriesCard = new Map<string, { list: BookCard[]; index: number }>()
  books.forEach((book, index) => {
    for (const key of seriesKeys(book)) if (!seriesCard.has(key)) seriesCard.set(key, { list: books, index })
  })

  let arrived = 0
  for (const book of arrivals) {
    const own = shownAt.get(book.id)
    if (own !== undefined) {
      const series = books[own]!.collapsedSeries
      books[own] = series ? { ...book, collapsedSeries: series } : book
      continue
    }
    const ownAdded = addedAt.get(book.id)
    if (ownAdded !== undefined) {
      const series = added[ownAdded]!.collapsedSeries
      added[ownAdded] = series ? { ...book, collapsedSeries: series } : book
      continue
    }
    if (counted.has(book.id)) continue

    const keys = seriesKeys(book)
    const card = keys.map((key) => seriesCard.get(key)).find((found) => found !== undefined)
    arrived += 1
    if (card) {
      card.list[card.index] = withOneMore(card.list[card.index]!, book)
      counted.add(book.id)
      continue
    }
    if (keys.length > 0 && !allShown) {
      counted.add(book.id)
      continue
    }
    addedAt.set(book.id, added.length)
    for (const key of keys) seriesCard.set(key, { list: added, index: added.length })
    added.push(keys.length > 0 ? asSeriesCard(book) : book)
  }
  return { books: [...added, ...books], added, arrived }
}
