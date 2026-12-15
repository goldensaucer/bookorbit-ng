import { describe, expect, it } from 'vitest'
import type { BookCard } from '@bookorbit/types'

import { foldScanBooks } from './fold-scan-books'

function book(id: number, overrides: Partial<BookCard> = {}): BookCard {
  return {
    id,
    status: 'active',
    title: `Book ${id}`,
    authors: [],
    seriesId: null,
    seriesName: null,
    seriesIndex: null,
    files: [],
    addedAt: `2025-11-0${(id % 9) + 1}T10:00:00.000Z`,
    updatedAt: null,
    ...overrides,
  } as BookCard
}

const courier = { seriesId: 7, seriesName: 'The Daily Courier' }

function seriesCard(id: number, bookCount: number, overrides: Partial<BookCard> = {}): BookCard {
  return book(id, {
    ...courier,
    collapsedSeries: { bookCount, readCount: 1, coverBookIds: [id], seriesLatestAddedAt: '2025-11-01T10:00:00.000Z' },
    ...overrides,
  })
}

describe('foldScanBooks', () => {
  it("counts an arriving issue on its title's card, and adds no card for it", () => {
    const shown = [book(1), seriesCard(2, 40)]

    const result = foldScanBooks(shown, [book(50, courier), book(51, courier)], new Set())

    expect(result.books.map((card) => card.id)).toEqual([1, 2])
    expect(result.books[1]!.collapsedSeries).toMatchObject({ bookCount: 42, readCount: 1, coverBookIds: [2] })
    expect(result.added).toEqual([])
    expect(result.arrived).toBe(2)
    expect(shown[1]!.collapsedSeries!.bookCount).toBe(40)
  })

  it("moves the card's latest arrival on, never back", () => {
    const shown = [seriesCard(2, 40, {})]

    const later = foldScanBooks(shown, [book(50, { ...courier, addedAt: '2025-12-01T10:00:00.000Z' })], new Set())
    const earlier = foldScanBooks(shown, [book(51, { ...courier, addedAt: '2024-01-01T10:00:00.000Z' })], new Set())

    expect(later.books[0]!.collapsedSeries!.seriesLatestAddedAt).toBe('2025-12-01T10:00:00.000Z')
    expect(earlier.books[0]!.collapsedSeries!.seriesLatestAddedAt).toBe('2025-11-01T10:00:00.000Z')
  })

  it('makes one card of a new title, however many of its issues arrive together', () => {
    const result = foldScanBooks([book(1)], [book(50, courier), book(51, courier), book(52, courier)], new Set())

    expect(result.books.map((card) => card.id)).toEqual([50, 1])
    expect(result.added.map((card) => card.id)).toEqual([50])
    expect(result.books[0]!.collapsedSeries).toMatchObject({ bookCount: 3, coverBookIds: [50], firstVolumeBookId: 50 })
    expect(result.arrived).toBe(3)
  })

  it('keeps counting on a card an earlier batch made', () => {
    const counted = new Set<number>()
    const first = foldScanBooks([], [book(50, courier)], counted)

    const second = foldScanBooks(first.books, [book(51, courier)], counted)

    expect(second.books).toHaveLength(1)
    expect(second.books[0]!.collapsedSeries!.bookCount).toBe(2)
  })

  it('does not count a book twice when it arrives again', () => {
    const counted = new Set<number>()
    const first = foldScanBooks([seriesCard(2, 40)], [book(50, courier)], counted)

    const again = foldScanBooks(first.books, [book(50, courier)], counted)

    expect(again.books[0]!.collapsedSeries!.bookCount).toBe(41)
    expect(again.arrived).toBe(0)
  })

  it("refreshes the card's own book and keeps what the card counts", () => {
    const result = foldScanBooks([seriesCard(2, 40)], [book(2, { ...courier, title: 'Renamed' })], new Set())

    expect(result.books[0]).toMatchObject({ id: 2, title: 'Renamed', collapsedSeries: { bookCount: 40 } })
    expect(result.arrived).toBe(0)
  })

  it('folds by name when a card carries no series id', () => {
    const shown = [seriesCard(2, 40, { seriesId: null })]

    const result = foldScanBooks(shown, [book(50, { seriesId: 7, seriesName: ' the daily courier ' })], new Set())

    expect(result.books).toHaveLength(1)
    expect(result.books[0]).toMatchObject({ seriesId: 7, collapsedSeries: { bookCount: 41 } })
  })

  it('turns a plain card of the same series into the series card', () => {
    const result = foldScanBooks([book(2, courier)], [book(50, courier)], new Set())

    expect(result.books).toHaveLength(1)
    expect(result.books[0]!.collapsedSeries).toMatchObject({ bookCount: 2, coverBookIds: [2] })
  })

  it('adds a book without a series as its own card, as a flat page does', () => {
    const result = foldScanBooks([seriesCard(2, 40)], [book(60), book(61)], new Set())

    expect(result.books.map((card) => card.id)).toEqual([60, 61, 2])
    expect(result.added.every((card) => card.collapsedSeries === undefined)).toBe(true)
    expect(result.arrived).toBe(2)
  })

  it('keeps two titles apart', () => {
    const result = foldScanBooks([seriesCard(2, 40)], [book(70, { seriesId: 9, seriesName: 'Harbour Weekly' })], new Set())

    expect(result.books.map((card) => card.id)).toEqual([70, 2])
    expect(result.books[1]!.collapsedSeries!.bookCount).toBe(40)
  })

  describe("while some of the page's cards are still to load", () => {
    const harbour = { seriesId: 9, seriesName: 'Harbour Weekly' }

    it('makes no card for a title the page does not show, whose own card may be among them', () => {
      const shown = [seriesCard(2, 40)]
      const counted = new Set<number>()

      const result = foldScanBooks(shown, [book(70, harbour), book(71, harbour)], counted, false)

      expect(result.books).toEqual(shown)
      expect(result.added).toEqual([])
      expect(result.arrived).toBe(2)
      expect([...counted]).toEqual([70, 71])
    })

    it('does not count such a book again when it arrives a second time', () => {
      const counted = new Set<number>()
      foldScanBooks([seriesCard(2, 40)], [book(70, harbour)], counted, false)

      const again = foldScanBooks([seriesCard(2, 40)], [book(70, harbour)], counted, false)

      expect(again.arrived).toBe(0)
      expect(again.added).toEqual([])
    })

    it('still counts a book into the card of a title the page shows', () => {
      const result = foldScanBooks([seriesCard(2, 40)], [book(50, courier)], new Set(), false)

      expect(result.books.map((card) => [card.id, card.collapsedSeries?.bookCount])).toEqual([[2, 41]])
      expect(result.arrived).toBe(1)
    })

    it('still gives a book without a series its own card', () => {
      const result = foldScanBooks([seriesCard(2, 40)], [book(60)], new Set(), false)

      expect(result.books.map((card) => card.id)).toEqual([60, 2])
    })
  })
})
