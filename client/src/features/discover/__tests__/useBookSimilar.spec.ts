import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import type { DiscoveryBook, DiscoveryBookSimilar } from '@bookorbit/types'

const api = vi.hoisted(() => ({
  fetchBookSimilar: vi.fn<(bookId: number) => Promise<DiscoveryBookSimilar>>(),
  requestBookSimilar: vi.fn<(bookId: number) => Promise<DiscoveryBookSimilar>>(),
}))
vi.mock('../api/discover.api', () => api)

const { useBookSimilar } = await import('../composables/useBookSimilar')

function outside(workId: string): DiscoveryBook {
  return {
    workId,
    goodreadsBookId: `gr${workId}`,
    title: `Book ${workId}`,
    author: null,
    coverUrl: null,
    rating: null,
    ratingsCount: null,
    pageCount: null,
    description: null,
  }
}

function answer(patch: Partial<DiscoveryBookSimilar> = {}): DiscoveryBookSimilar {
  return { state: 'ready', canFetch: true, books: [outside('1')], ...patch }
}

function setup(bookId = ref(7), enabled = ref(true), shown = ref(false)) {
  const scope = effectScope()
  const similar = scope.run(() => useBookSimilar(bookId, { enabled, shown }))!
  return { similar, bookId, enabled, shown, scope }
}

const nothingStored = () => answer({ state: 'not_fetched', books: [] })

describe('useBookSimilar', () => {
  beforeEach(() => {
    api.fetchBookSimilar.mockReset().mockResolvedValue(answer())
    api.requestBookSimilar.mockReset().mockResolvedValue(answer())
  })

  it('reads what is stored for the book without asking Goodreads', async () => {
    const { similar } = setup()
    expect(similar.offered.value).toBe(false)

    await flushPromises()

    expect(api.fetchBookSimilar).toHaveBeenCalledWith(7)
    expect(api.requestBookSimilar).not.toHaveBeenCalled()
    expect(similar.books.value.map((book) => book.workId)).toEqual(['1'])
    expect(similar.state.value).toBe('ready')
    expect(similar.offered.value).toBe(true)
  })

  it.each([
    [answer({ books: [] }), false],
    [answer({ state: 'unmatched', books: [] }), false],
    [answer({ state: 'not_fetched', books: [] }), true],
    [answer({ state: 'not_fetched', canFetch: false, books: [] }), false],
  ])('offers something only when there are books or a question to ask (%#)', async (stored, offered) => {
    api.fetchBookSimilar.mockResolvedValue(stored)
    const { similar } = setup()
    await flushPromises()

    expect(similar.offered.value).toBe(offered)
  })

  it('reads nothing while turned off, and reads once turned on', async () => {
    const { similar, enabled } = setup(ref(7), ref(false))
    await flushPromises()
    expect(api.fetchBookSimilar).not.toHaveBeenCalled()
    expect(similar.offered.value).toBe(false)

    enabled.value = true
    await flushPromises()

    expect(api.fetchBookSimilar).toHaveBeenCalledTimes(1)
  })

  it('offers nothing when the stored answer cannot be read', async () => {
    api.fetchBookSimilar.mockRejectedValue(new Error('500'))
    const { similar } = setup()
    await flushPromises()

    expect(similar.offered.value).toBe(false)
    expect(similar.state.value).toBeNull()
  })

  it('asks Goodreads on request and keeps an empty answer on offer', async () => {
    api.fetchBookSimilar.mockResolvedValue(answer({ state: 'not_fetched', books: [] }))
    api.requestBookSimilar.mockResolvedValue(answer({ state: 'unmatched', books: [] }))
    const { similar } = setup()
    await flushPromises()

    const asking = similar.ask()
    expect(similar.asking.value).toBe(true)
    await asking

    expect(api.requestBookSimilar).toHaveBeenCalledWith(7)
    expect(similar.asking.value).toBe(false)
    expect(similar.state.value).toBe('unmatched')
    expect(similar.offered.value).toBe(true)
  })

  it('asks once while an answer is on its way', async () => {
    api.fetchBookSimilar.mockResolvedValue(answer({ state: 'not_fetched', books: [] }))
    const { similar } = setup()
    await flushPromises()

    await Promise.all([similar.ask(), similar.ask()])

    expect(api.requestBookSimilar).toHaveBeenCalledTimes(1)
  })

  it('reports a question Goodreads did not answer and can ask again', async () => {
    api.fetchBookSimilar.mockResolvedValue(answer({ state: 'not_fetched', books: [] }))
    api.requestBookSimilar.mockRejectedValueOnce(new Error('503'))
    const { similar } = setup()
    await flushPromises()

    await similar.ask()
    expect(similar.askFailed.value).toBe(true)
    expect(similar.asking.value).toBe(false)
    expect(similar.state.value).toBe('not_fetched')

    await similar.ask()
    expect(similar.askFailed.value).toBe(false)
    expect(similar.state.value).toBe('ready')
  })

  it('starts over for another book and drops answers about the one before', async () => {
    let answerStored: (value: DiscoveryBookSimilar) => void = () => undefined
    let answerAsked: (value: DiscoveryBookSimilar) => void = () => undefined
    api.fetchBookSimilar.mockImplementation((bookId) =>
      bookId === 7 ? Promise.resolve(answer({ state: 'not_fetched', books: [] })) : new Promise((resolve) => (answerStored = resolve)),
    )
    api.requestBookSimilar.mockImplementation(() => new Promise((resolve) => (answerAsked = resolve)))
    const { similar, bookId } = setup()
    await flushPromises()
    const asking = similar.ask()

    bookId.value = 8
    await nextTick()
    expect(similar.asking.value).toBe(false)
    expect(similar.offered.value).toBe(false)

    answerAsked(answer({ books: [outside('old')] }))
    await asking
    expect(similar.books.value).toEqual([])

    answerStored(answer({ books: [outside('new')] }))
    await flushPromises()
    expect(similar.books.value.map((book) => book.workId)).toEqual(['new'])
  })

  describe('once the list is shown', () => {
    it('asks Goodreads about a book with nothing stored, and not before', async () => {
      let answerAsked: (value: DiscoveryBookSimilar) => void = () => undefined
      api.fetchBookSimilar.mockResolvedValue(nothingStored())
      api.requestBookSimilar.mockImplementation(() => new Promise((resolve) => (answerAsked = resolve)))
      const { similar, shown } = setup()
      await flushPromises()
      expect(api.requestBookSimilar).not.toHaveBeenCalled()

      shown.value = true
      await nextTick()
      expect(api.requestBookSimilar).toHaveBeenCalledTimes(1)
      expect(api.requestBookSimilar).toHaveBeenCalledWith(7)
      expect(similar.asking.value).toBe(true)

      answerAsked(answer())
      await flushPromises()

      expect(similar.asking.value).toBe(false)
      expect(similar.books.value.map((book) => book.workId)).toEqual(['1'])
    })

    it('asks as soon as the stored answer is read when the list is already shown', async () => {
      api.fetchBookSimilar.mockResolvedValue(nothingStored())
      setup(ref(7), ref(true), ref(true))
      await flushPromises()

      expect(api.requestBookSimilar).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['a list is stored', answer()],
      ['Goodreads has no such book', answer({ state: 'unmatched', books: [] })],
      ['Goodreads is turned off', answer({ state: 'not_fetched', canFetch: false, books: [] })],
    ])('asks nothing when %s', async (_name, stored) => {
      api.fetchBookSimilar.mockResolvedValue(stored)
      setup(ref(7), ref(true), ref(true))
      await flushPromises()

      expect(api.requestBookSimilar).not.toHaveBeenCalled()
    })

    it('does not ask again by itself after Goodreads did not answer', async () => {
      api.fetchBookSimilar.mockResolvedValue(nothingStored())
      api.requestBookSimilar.mockRejectedValueOnce(new Error('503'))
      const { similar, shown } = setup(ref(7), ref(true), ref(true))
      await flushPromises()
      expect(similar.askFailed.value).toBe(true)

      shown.value = false
      await nextTick()
      shown.value = true
      await flushPromises()
      expect(api.requestBookSimilar).toHaveBeenCalledTimes(1)

      await similar.ask()
      expect(api.requestBookSimilar).toHaveBeenCalledTimes(2)
      expect(similar.askFailed.value).toBe(false)
      expect(similar.state.value).toBe('ready')
    })

    it('asks about the next book too', async () => {
      api.fetchBookSimilar.mockResolvedValue(nothingStored())
      const { bookId } = setup(ref(7), ref(true), ref(true))
      await flushPromises()

      bookId.value = 8
      await flushPromises()

      expect(api.requestBookSimilar.mock.calls).toEqual([[7], [8]])
    })
  })
})
