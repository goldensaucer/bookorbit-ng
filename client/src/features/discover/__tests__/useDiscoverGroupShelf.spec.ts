import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, type EffectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'
import type { DiscoveryBook, DiscoveryShelves } from '@bookorbit/types'

const mocks = vi.hoisted(() => ({
  fetchDiscoveryShelves: vi.fn<() => Promise<DiscoveryShelves>>(),
}))

vi.mock('../api/discover.api', () => ({
  fetchDiscoveryShelves: mocks.fetchDiscoveryShelves,
}))

const { useDiscoverGroupShelf } = await import('../composables/useDiscoverGroupShelf')

type Kind = Parameters<typeof useDiscoverGroupShelf>[0]

function book(workId: string): DiscoveryBook {
  return {
    workId,
    goodreadsBookId: `gr${workId}`,
    title: `Book ${workId}`,
    author: 'Someone',
    coverUrl: null,
    rating: 4.1,
    ratingsCount: 1200,
    pageCount: 300,
    description: null,
  }
}

function books(prefix: string, count: number): DiscoveryBook[] {
  return Array.from({ length: count }, (_, index) => book(`${prefix}${index + 1}`))
}

function stored(patch: Partial<DiscoveryShelves> = {}): DiscoveryShelves {
  return {
    becauseYouRead: [
      { seed: { title: 'Dune', bookId: 11 }, books: books('d', 5) },
      { seed: { title: 'Emma', bookId: null }, books: books('e', 4) },
    ],
    suggestedGenres: [{ genre: 'Crime', books: books('c', 6) }],
    finishedCount: 9,
    lastRefreshedAt: '2026-12-01T10:00:00.000Z',
    ...patch,
  }
}

const scopes: EffectScope[] = []

function open(kind: Kind, position = 0, limit = 20) {
  const scope = effectScope()
  scopes.push(scope)
  const shelf = scope.run(() => useDiscoverGroupShelf(kind, position, limit))!
  return { shelf, close: () => scope.stop() }
}

describe('useDiscoverGroupShelf', () => {
  beforeEach(() => {
    for (const scope of scopes.splice(0)) scope.stop()
    mocks.fetchDiscoveryShelves.mockReset().mockResolvedValue(stored())
  })

  it('shows the finished book in its place among the shelves of its kind', async () => {
    const first = open('because-you-read', 0).shelf
    const second = open('because-you-read', 1).shelf
    await first.load()

    expect(first.subject.value).toBe('Dune')
    expect(first.books.value.map((entry) => entry.workId)).toEqual(['d1', 'd2', 'd3', 'd4', 'd5'])
    expect(second.subject.value).toBe('Emma')
    expect(second.books.value).toHaveLength(4)
    expect(first.emptyReason.value).toBeNull()
  })

  it('shows a genre for a genre shelf', async () => {
    const { shelf } = open('suggested-genre')
    await shelf.load()

    expect(shelf.subject.value).toBe('Crime')
    expect(shelf.books.value).toHaveLength(6)
  })

  it('holds no more books than its limit, and follows a limit that changes', async () => {
    const scope = effectScope()
    scopes.push(scope)
    const limit = ref(3)
    const shelf = scope.run(() => useDiscoverGroupShelf('because-you-read', 0, limit))!
    await shelf.load()

    expect(shelf.books.value.map((entry) => entry.workId)).toEqual(['d1', 'd2', 'd3'])

    limit.value = 4
    expect(shelf.books.value).toHaveLength(4)
  })

  it('fills every shelf on the page from one request', async () => {
    const shelves = [open('because-you-read', 0).shelf, open('because-you-read', 1).shelf, open('suggested-genre', 0).shelf]
    await Promise.all(shelves.map((shelf) => shelf.load()))

    expect(mocks.fetchDiscoveryShelves).toHaveBeenCalledTimes(1)
    expect(shelves.map((shelf) => shelf.subject.value)).toEqual(['Dune', 'Emma', 'Crime'])
  })

  it('is loading until the answer arrives', async () => {
    let answer!: (value: DiscoveryShelves) => void
    mocks.fetchDiscoveryShelves.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { shelf } = open('because-you-read')

    const loaded = shelf.load()
    expect(shelf.loading.value).toBe(true)
    expect(shelf.subject.value).toBeNull()

    answer(stored())
    await loaded
    expect(shelf.loading.value).toBe(false)
    expect(shelf.subject.value).toBe('Dune')
  })

  it.each([
    ['nothing finished', stored({ becauseYouRead: [], suggestedGenres: [], finishedCount: 0, lastRefreshedAt: null }), 'noReads'],
    ['finished books never looked up', stored({ becauseYouRead: [], suggestedGenres: [], lastRefreshedAt: null }), 'notLookedUp'],
    ['no group left for its place', stored({ becauseYouRead: [], suggestedGenres: [] }), 'noGroup'],
  ] as const)('says why it is empty with %s', async (_name, answer, reason) => {
    mocks.fetchDiscoveryShelves.mockResolvedValue(answer)
    const { shelf } = open('because-you-read')
    await shelf.load()

    expect(shelf.books.value).toEqual([])
    expect(shelf.subject.value).toBeNull()
    expect(shelf.emptyReason.value).toBe(reason)
  })

  it('has no group for a place past the last one', async () => {
    const { shelf } = open('suggested-genre', 1)
    await shelf.load()

    expect(shelf.emptyReason.value).toBe('noGroup')
  })

  it('reports a failed load and loads again on request', async () => {
    mocks.fetchDiscoveryShelves.mockRejectedValueOnce(new Error('500'))
    const { shelf } = open('because-you-read')

    await shelf.load()
    expect(shelf.failed.value).toBe(true)
    expect(shelf.loading.value).toBe(false)

    await shelf.load()
    expect(shelf.failed.value).toBe(false)
    expect(shelf.subject.value).toBe('Dune')
    expect(mocks.fetchDiscoveryShelves).toHaveBeenCalledTimes(2)
  })

  it('keeps the shelves it has on screen while it loads them again', async () => {
    const { shelf } = open('because-you-read')
    await shelf.load()

    let answer!: (value: DiscoveryShelves) => void
    mocks.fetchDiscoveryShelves.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const again = shelf.load()

    expect(shelf.loading.value).toBe(false)
    expect(shelf.subject.value).toBe('Dune')

    answer(stored({ becauseYouRead: [{ seed: { title: 'Persuasion', bookId: 3 }, books: books('p', 4) }] }))
    await again
    expect(shelf.subject.value).toBe('Persuasion')
  })

  it('forgets what it loaded once the last shelf has gone, and asks afresh on the next visit', async () => {
    const first = open('because-you-read', 0)
    const second = open('because-you-read', 1)
    await first.shelf.load()

    first.close()
    expect(second.shelf.subject.value).toBe('Emma')

    second.close()
    const later = open('because-you-read', 0).shelf
    expect(later.subject.value).toBeNull()
    expect(later.loading.value).toBe(true)

    await later.load()
    expect(mocks.fetchDiscoveryShelves).toHaveBeenCalledTimes(2)
    expect(later.subject.value).toBe('Dune')
  })

  it('ignores an answer that arrives after the last shelf has gone', async () => {
    let answer!: (value: DiscoveryShelves) => void
    mocks.fetchDiscoveryShelves.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const gone = open('because-you-read')
    void gone.shelf.load()
    gone.close()

    mocks.fetchDiscoveryShelves.mockResolvedValue(stored({ becauseYouRead: [{ seed: { title: 'Persuasion', bookId: 3 }, books: books('p', 4) }] }))
    const later = open('because-you-read').shelf
    await later.load()
    answer(stored())
    await flushPromises()

    expect(later.subject.value).toBe('Persuasion')
  })
})
