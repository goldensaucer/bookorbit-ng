import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { DiscoveryBook, DiscoveryBookSimilar, LinkedBookSummary } from '@bookorbit/types'
import { i18n } from '@/i18n'
import type { EditionEntry } from '@/features/book/lib/book-editions'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: string) => Promise<Response>>(),
  fetchBookSimilar: vi.fn<(bookId: number) => Promise<DiscoveryBookSimilar>>(),
  requestBookSimilar: vi.fn<(bookId: number) => Promise<DiscoveryBookSimilar>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))
vi.mock('@/features/discover/api/discover.api', () => ({
  fetchBookSimilar: mocks.fetchBookSimilar,
  requestBookSimilar: mocks.requestBookSimilar,
}))
vi.mock('@/features/discover/composables/useCanRequestBooks', async () => {
  const { computed } = await import('vue')
  return { useCanRequestBooks: () => computed(() => false) }
})

const DiscoverRow = (await import('../DiscoverRow.vue')).default

function entry(bookId: number, label: string, current = false, extra: Partial<LinkedBookSummary> = {}): EditionEntry {
  return {
    label,
    current,
    summary: {
      bookId,
      libraryId: 1,
      libraryName: 'Novels',
      title: 'Dune',
      formats: ['epub'],
      mediaKind: 'ebook',
      status: 'present',
      isLead: false,
      ...extra,
    },
  }
}

const editions = [entry(7, 'First edition', true, { isLead: true }), entry(8, 'Unabridged', false, { formats: ['m4b'], mediaKind: 'audiobook' })]

function response(data: unknown): Response {
  return { ok: true, status: 200, json: async () => data } as unknown as Response
}

function mountRow(props: Record<string, unknown> = {}) {
  return mount(DiscoverRow, {
    props: { bookId: 7, seriesName: null, authorCount: 0, ...props },
    global: {
      stubs: {
        BookCarousel: {
          name: 'BookCarousel',
          props: ['books', 'showSeriesIndex', 'currentBookId'],
          template: '<div data-testid="carousel">{{ books.length }}</div>',
        },
        EditionsTable: {
          name: 'EditionsTable',
          props: ['editions', 'canMakeMain', 'removableBookIds', 'pending'],
          emits: ['make-main', 'remove'],
          template: '<div data-testid="table">{{ editions.length }}</div>',
        },
      },
    },
  })
}

describe('DiscoverRow', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en'
    mocks.api.mockReset().mockImplementation(async (url) => response(url.endsWith('/recommendations') ? [{ id: 99, title: 'Similar' }] : []))
    mocks.fetchBookSimilar.mockReset().mockResolvedValue({ state: 'unmatched', canFetch: true, books: [] })
    mocks.requestBookSimilar.mockReset()
  })

  it('puts an Editions tab first and opens it, with Add edition in place of the scroll arrows', async () => {
    const wrapper = mountRow({ editions, canAddEdition: true })
    await flushPromises()

    const pills = wrapper.findAll('[data-testid^="discover-pill-"]')
    expect(pills.map((pill) => pill.attributes('data-testid'))).toEqual(['discover-pill-editions', 'discover-pill-similar'])
    expect(pills[0]!.text()).toBe('Editions2')
    expect(pills[0]!.attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-testid="table"]').text()).toBe('2')
    expect(wrapper.find('[data-testid="carousel"]').exists()).toBe(false)

    await wrapper.get('[data-testid="discover-add-edition"]').trigger('click')
    expect(wrapper.emitted('add-edition')).toHaveLength(1)
  })

  it('hides Add edition from a viewer who may not group editions', async () => {
    const wrapper = mountRow({ editions })
    await flushPromises()
    expect(wrapper.find('[data-testid="discover-add-edition"]').exists()).toBe(false)
  })

  it('has no Editions tab for a book with no other edition', async () => {
    const wrapper = mountRow({ editions: [entry(7, 'Only', true)] })
    await flushPromises()
    expect(wrapper.find('[data-testid="discover-pill-editions"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="carousel"]').text()).toBe('1')
  })

  it('comes back to the Editions tab when the strip asks for all editions', async () => {
    const wrapper = mountRow({ editions })
    await flushPromises()
    await wrapper.get('[data-testid="discover-pill-similar"]').trigger('click')
    expect(wrapper.find('[data-testid="table"]').exists()).toBe(false)

    await (wrapper.vm as unknown as { showEditions: () => Promise<void> }).showEditions()
    await flushPromises()
    expect(wrapper.find('[data-testid="table"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="discover-pill-editions"]').attributes('aria-pressed')).toBe('true')
  })

  it('passes the row actions up to the page', async () => {
    const wrapper = mountRow({ editions, canMakeMainEdition: true, removableEditionIds: [8] })
    await flushPromises()
    const table = wrapper.findComponent({ name: 'EditionsTable' })
    expect(table.props()).toMatchObject({ canMakeMain: true, removableBookIds: [8] })
    table.vm.$emit('make-main', 8)
    table.vm.$emit('remove', 8)
    expect(wrapper.emitted('make-main-edition')).toEqual([[8]])
    expect(wrapper.emitted('remove-edition')).toEqual([[8]])
  })

  it('moves to another tab when the last other edition is removed', async () => {
    const wrapper = mountRow({ editions })
    await flushPromises()
    await wrapper.setProps({ editions: [] })
    expect(wrapper.find('[data-testid="discover-pill-editions"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="carousel"]').text()).toBe('1')
  })

  describe('tab names', () => {
    beforeEach(() => {
      mocks.api.mockImplementation(async (url) =>
        response(
          url.endsWith('/recommendations')
            ? [{ id: 99, title: 'Similar' }]
            : url.endsWith('/series-books')
              ? [{ id: 2, seriesIndex: '2026.1100' }]
              : [],
        ),
      )
    })

    function tabs(wrapper: ReturnType<typeof mountRow>) {
      return wrapper.findAll('[data-testid^="discover-pill-"]').map((pill) => pill.text())
    }

    it("calls an issue's shelves More Issues and Similar Magazines, with no sort key on the covers", async () => {
      const wrapper = mountRow({ seriesName: 'Harvard Business Review', magazine: true })
      await flushPromises()

      expect(tabs(wrapper)).toEqual(['More Issues', 'Similar Magazines'])
      expect(wrapper.findComponent({ name: 'BookCarousel' }).props('showSeriesIndex')).toBe(false)
    })

    it('keeps the book names and series numbers for a book', async () => {
      const wrapper = mountRow({ seriesName: 'Dune' })
      await flushPromises()

      expect(tabs(wrapper)).toEqual(['More in Series', 'Similar Books'])
      expect(wrapper.findComponent({ name: 'BookCarousel' }).props('showSeriesIndex')).toBe(true)
    })
  })

  describe('the series shelf', () => {
    function seriesBooks(ids: number[]) {
      mocks.api.mockImplementation(async (url) =>
        response(
          url.endsWith('/series-books') ? ids.map((id) => ({ id, seriesIndex: String(id) })) : url.endsWith('/recommendations') ? [{ id: 99 }] : [],
        ),
      )
    }

    function shelf(wrapper: ReturnType<typeof mountRow>) {
      const carousel = wrapper.findComponent({ name: 'BookCarousel' })
      return { ids: (carousel.props('books') as Array<{ id: number }>).map((book) => book.id), currentBookId: carousel.props('currentBookId') }
    }

    it('keeps the open issue in its place among the issues around it, for the shelf to open on', async () => {
      seriesBooks([6, 7, 8])
      const wrapper = mountRow({ seriesName: 'Nintendo Power', magazine: true })
      await flushPromises()

      expect(shelf(wrapper)).toEqual({ ids: [6, 7, 8], currentBookId: 7 })
    })

    it('leaves the open book off a book series shelf', async () => {
      seriesBooks([6, 7, 8])
      const wrapper = mountRow({ seriesName: 'Dune' })
      await flushPromises()

      expect(shelf(wrapper).ids).toEqual([6, 8])
    })

    it('has no More Issues tab for an issue alone in its run', async () => {
      seriesBooks([7])
      const wrapper = mountRow({ seriesName: 'Nintendo Power', magazine: true })
      await flushPromises()

      expect(wrapper.findAll('[data-testid^="discover-pill-"]').map((pill) => pill.text())).toEqual(['Similar Magazines'])
    })
  })

  describe('what readers also enjoyed', () => {
    function outside(workId: string, title: string): DiscoveryBook {
      return {
        workId,
        goodreadsBookId: `gr${workId}`,
        title,
        author: 'Someone Else',
        coverUrl: null,
        rating: 4.1,
        ratingsCount: 900,
        pageCount: 300,
        description: null,
      }
    }

    function pillIds(wrapper: ReturnType<typeof mountRow>) {
      return wrapper.findAll('[data-testid^="discover-pill-"]').map((pill) => pill.attributes('data-testid'))
    }

    function coverLinks(wrapper: ReturnType<typeof mountRow>) {
      return wrapper.findAll('[data-testid="discover-cover-card"] a').map((link) => link.attributes('href'))
    }

    async function openReaders(wrapper: ReturnType<typeof mountRow>) {
      await wrapper.get('[data-testid="discover-pill-readers"]').trigger('click')
      await flushPromises()
    }

    it('adds a last tab of books that are not in the library, each opening on Goodreads', async () => {
      mocks.fetchBookSimilar.mockResolvedValue({ state: 'ready', canFetch: true, books: [outside('1', 'Hyperion'), outside('2', 'Foundation')] })
      const wrapper = mountRow()
      await flushPromises()

      expect(mocks.fetchBookSimilar).toHaveBeenCalledWith(7)
      expect(pillIds(wrapper)).toEqual(['discover-pill-similar', 'discover-pill-readers'])
      expect(wrapper.get('[data-testid="discover-pill-readers"]').text()).toBe('Readers Also Enjoyed')
      // The library's own shelf stays the one that opens first.
      expect(wrapper.get('[data-testid="discover-pill-similar"]').attributes('aria-pressed')).toBe('true')

      await openReaders(wrapper)

      expect(coverLinks(wrapper)).toEqual(['https://www.goodreads.com/book/show/gr1', 'https://www.goodreads.com/book/show/gr2'])
      expect(wrapper.find('[data-testid="carousel"]').exists()).toBe(false)
      expect(mocks.requestBookSimilar).not.toHaveBeenCalled()
    })

    it('asks Goodreads when the tab is opened, not when the page is, and shows what comes back', async () => {
      let answerAsked: (value: DiscoveryBookSimilar) => void = () => undefined
      mocks.fetchBookSimilar.mockResolvedValue({ state: 'not_fetched', canFetch: true, books: [] })
      mocks.requestBookSimilar.mockImplementation(() => new Promise((resolve) => (answerAsked = resolve)))
      const wrapper = mountRow()
      await flushPromises()
      expect(mocks.requestBookSimilar).not.toHaveBeenCalled()

      await openReaders(wrapper)

      expect(mocks.requestBookSimilar).toHaveBeenCalledTimes(1)
      expect(mocks.requestBookSimilar).toHaveBeenCalledWith(7)
      expect(wrapper.get('[data-testid="discover-readers-asking"]').text()).toBe(
        'Asking Goodreads what readers of this book also enjoyed. This takes a few seconds.',
      )
      expect(wrapper.find('[data-testid="discover-readers-retry"]').exists()).toBe(false)

      answerAsked({ state: 'ready', canFetch: true, books: [outside('1', 'Hyperion')] })
      await flushPromises()

      expect(coverLinks(wrapper)).toEqual(['https://www.goodreads.com/book/show/gr1'])
      expect(wrapper.find('[data-testid="discover-readers-asking"]').exists()).toBe(false)
    })

    it('asks once, however often the tab is opened', async () => {
      mocks.fetchBookSimilar.mockResolvedValue({ state: 'not_fetched', canFetch: true, books: [] })
      mocks.requestBookSimilar.mockResolvedValue({ state: 'ready', canFetch: true, books: [outside('1', 'Hyperion')] })
      const wrapper = mountRow()
      await flushPromises()

      await openReaders(wrapper)
      await wrapper.get('[data-testid="discover-pill-similar"]').trigger('click')
      await openReaders(wrapper)

      expect(mocks.requestBookSimilar).toHaveBeenCalledTimes(1)
      expect(coverLinks(wrapper)).toHaveLength(1)
    })

    it('keeps the tab open on the answer when Goodreads has no such book', async () => {
      mocks.fetchBookSimilar.mockResolvedValue({ state: 'not_fetched', canFetch: true, books: [] })
      mocks.requestBookSimilar.mockResolvedValue({ state: 'unmatched', canFetch: true, books: [] })
      const wrapper = mountRow()
      await flushPromises()
      await openReaders(wrapper)

      expect(wrapper.get('[data-testid="discover-readers-shelf"]').text()).toBe('Goodreads has no match for this book.')
      expect(pillIds(wrapper)).toContain('discover-pill-readers')
    })

    it('says when Goodreads did not answer, and asks again only when the reader says to', async () => {
      mocks.fetchBookSimilar.mockResolvedValue({ state: 'not_fetched', canFetch: true, books: [] })
      mocks.requestBookSimilar.mockRejectedValueOnce(new Error('503'))
      mocks.requestBookSimilar.mockResolvedValueOnce({ state: 'ready', canFetch: true, books: [outside('1', 'Hyperion')] })
      const wrapper = mountRow()
      await flushPromises()
      await openReaders(wrapper)

      expect(wrapper.get('[data-testid="discover-readers-failed"]').text()).toBe('Goodreads did not answer. Try again in a moment.')
      expect(wrapper.find('[data-testid="discover-readers-asking"]').exists()).toBe(false)

      await wrapper.get('[data-testid="discover-pill-similar"]').trigger('click')
      await openReaders(wrapper)
      expect(mocks.requestBookSimilar).toHaveBeenCalledTimes(1)

      await wrapper.get('[data-testid="discover-readers-retry"]').trigger('click')
      await flushPromises()

      expect(mocks.requestBookSimilar).toHaveBeenCalledTimes(2)
      expect(coverLinks(wrapper)).toHaveLength(1)
    })

    it.each([
      ['Goodreads has no such book', { state: 'unmatched', canFetch: true, books: [] }],
      ['everything on the list is already owned', { state: 'ready', canFetch: true, books: [] }],
      ['Goodreads is turned off and nothing is stored', { state: 'not_fetched', canFetch: false, books: [] }],
    ] as Array<[string, DiscoveryBookSimilar]>)('has no such tab when %s', async (_name, answer) => {
      mocks.fetchBookSimilar.mockResolvedValue(answer)
      const wrapper = mountRow()
      await flushPromises()

      expect(pillIds(wrapper)).toEqual(['discover-pill-similar'])
    })

    it('leaves the tab out, and the page working, when its answer cannot be read', async () => {
      mocks.fetchBookSimilar.mockRejectedValue(new Error('500'))
      const wrapper = mountRow()
      await flushPromises()

      expect(pillIds(wrapper)).toEqual(['discover-pill-similar'])
      expect(wrapper.get('[data-testid="carousel"]').text()).toBe('1')
    })

    it('asks nothing about a magazine issue', async () => {
      const wrapper = mountRow({ magazine: true })
      await flushPromises()

      expect(mocks.fetchBookSimilar).not.toHaveBeenCalled()
      expect(pillIds(wrapper)).toEqual(['discover-pill-similar'])
    })

    it('opens on it when the library has nothing else to show for the book', async () => {
      mocks.api.mockImplementation(async () => response([]))
      mocks.fetchBookSimilar.mockResolvedValue({ state: 'ready', canFetch: true, books: [outside('1', 'Hyperion')] })
      const wrapper = mountRow()
      await flushPromises()

      expect(pillIds(wrapper)).toEqual(['discover-pill-readers'])
      expect(wrapper.get('[data-testid="discover-pill-readers"]').attributes('aria-pressed')).toBe('true')
      expect(coverLinks(wrapper)).toHaveLength(1)
    })

    it('asks straight away when it is the only shelf the book has, since it is the one that opens', async () => {
      mocks.api.mockImplementation(async () => response([]))
      mocks.fetchBookSimilar.mockResolvedValue({ state: 'not_fetched', canFetch: true, books: [] })
      mocks.requestBookSimilar.mockResolvedValue({ state: 'ready', canFetch: true, books: [outside('1', 'Hyperion')] })
      const wrapper = mountRow()
      await flushPromises()

      expect(mocks.requestBookSimilar).toHaveBeenCalledTimes(1)
      expect(wrapper.get('[data-testid="discover-pill-readers"]').attributes('aria-pressed')).toBe('true')
      expect(coverLinks(wrapper)).toHaveLength(1)
    })

    it('starts over for the next book, dropping a late answer about the one before', async () => {
      let answerFirst: (value: DiscoveryBookSimilar) => void = () => undefined
      mocks.fetchBookSimilar.mockImplementation((bookId) =>
        bookId === 7
          ? new Promise<DiscoveryBookSimilar>((resolve) => (answerFirst = resolve))
          : Promise.resolve({ state: 'ready', canFetch: true, books: [outside('2', 'Foundation')] }),
      )
      const wrapper = mountRow()
      await flushPromises()

      await wrapper.setProps({ bookId: 8 })
      await flushPromises()
      answerFirst({ state: 'ready', canFetch: true, books: [outside('1', 'Hyperion'), outside('3', 'Neuromancer')] })
      await flushPromises()
      await openReaders(wrapper)

      expect(coverLinks(wrapper)).toEqual(['https://www.goodreads.com/book/show/gr2'])
    })
  })
})
