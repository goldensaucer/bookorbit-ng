import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import type { DiscoveryBook, DiscoveryOverview, DiscoveryShelves, DiscoverySuggestion } from '@bookorbit/types'

const mocks = vi.hoisted(() => ({
  fetchDiscoveryOverview: vi.fn<() => Promise<DiscoveryOverview>>(),
  fetchDiscoveryShelves: vi.fn<() => Promise<DiscoveryShelves>>(),
  startDiscoveryRefresh: vi.fn<() => Promise<unknown>>(),
  wide: { value: true },
}))

vi.mock('@/features/discover/api/discover.api', () => ({
  fetchDiscoveryOverview: mocks.fetchDiscoveryOverview,
  fetchDiscoveryShelves: mocks.fetchDiscoveryShelves,
  startDiscoveryRefresh: mocks.startDiscoveryRefresh,
}))

vi.mock('@/features/discover/composables/useCanRequestBooks', async () => {
  const { computed } = await import('vue')
  return { useCanRequestBooks: () => computed(() => false) }
})

vi.mock('@vueuse/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vueuse/core')>()
  const { computed } = await import('vue')
  return { ...actual, useBreakpoints: () => ({ sm: computed(() => mocks.wide.value) }) }
})

const DashboardSuggestionsShelf = (await import('./DashboardSuggestionsShelf.vue')).default

function suggestion(workId: string, patch: Partial<DiscoverySuggestion> = {}): DiscoverySuggestion {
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
    becauseOf: [{ title: 'A finished book', bookId: 1 }],
    becauseOfCount: 1,
    libraryBook: null,
    onHardcoverWantToRead: false,
    ...patch,
  }
}

function overview(patch: Partial<DiscoveryOverview> = {}): DiscoveryOverview {
  return {
    suggestions: [suggestion('1'), suggestion('2', { libraryBook: { id: 40, readStatus: null } }), suggestion('3')],
    seeds: { total: 3, used: 3, pending: 0, unmatched: 0 },
    lastRefreshedAt: '2026-12-01T10:00:00.000Z',
    lastOutcome: 'ok',
    run: { running: false, phase: null, done: 0, total: 0 },
    goodreadsEnabled: true,
    hardcover: 'not_connected',
    dismissedCount: 0,
    ...patch,
  }
}

type ShelfGroup = { kind: 'because-you-read' | 'suggested-genre'; position: number }

const mounted: Array<{ unmount: () => void }> = []

async function mountShelf(props: { title?: string; limit?: number; rows?: number; group?: ShelfGroup } = {}) {
  const wrapper = mount(DashboardSuggestionsShelf, {
    props: { title: 'Suggested for You', ...props },
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

function groupBooks(prefix: string, count: number): DiscoveryBook[] {
  return Array.from({ length: count }, (_, index) => {
    const {
      becauseOf: _because,
      becauseOfCount: _count,
      libraryBook: _copy,
      onHardcoverWantToRead: _wanted,
      ...book
    } = suggestion(`${prefix}${index + 1}`)
    return book
  })
}

function groupShelves(patch: Partial<DiscoveryShelves> = {}): DiscoveryShelves {
  return {
    becauseYouRead: [
      { seed: { title: 'Dune', bookId: 11 }, books: groupBooks('d', 5) },
      { seed: { title: 'Emma', bookId: null }, books: groupBooks('e', 4) },
    ],
    suggestedGenres: [{ genre: 'Crime', books: groupBooks('c', 6) }],
    finishedCount: 9,
    lastRefreshedAt: '2026-12-01T10:00:00.000Z',
    ...patch,
  }
}

function cardLinks(wrapper: Awaited<ReturnType<typeof mountShelf>>) {
  return wrapper.findAll('[data-testid="discover-cover-card"] a').map((link) => link.attributes('href'))
}

function many(count: number): DiscoverySuggestion[] {
  return Array.from({ length: count }, (_, index) => suggestion(String(index + 1)))
}

describe('DashboardSuggestionsShelf', () => {
  beforeEach(() => {
    // The grouped shelves share what they loaded for as long as one of them is mounted.
    for (const wrapper of mounted.splice(0)) wrapper.unmount()
    mocks.wide.value = true
    mocks.fetchDiscoveryOverview.mockReset().mockResolvedValue(overview())
    mocks.fetchDiscoveryShelves.mockReset().mockResolvedValue(groupShelves())
    mocks.startDiscoveryRefresh.mockReset()
  })

  it('shows the suggestions that are not in the library, best first, with how many', async () => {
    const wrapper = await mountShelf()

    expect(wrapper.get('h2').text()).toBe('Suggested for You')
    expect(cardLinks(wrapper)).toEqual(['https://www.goodreads.com/book/show/gr1', 'https://www.goodreads.com/book/show/gr3'])
    expect(wrapper.get('h2 + span').text()).toBe('2')
    expect(wrapper.text()).toContain('Not in your library')
    expect(wrapper.find('[data-testid="dashboard-suggestions-empty"]').exists()).toBe(false)
  })

  it('links to Discover for the rest', async () => {
    const wrapper = await mountShelf()

    const seeAll = wrapper.getComponent(RouterLinkStub)
    expect(seeAll.props('to')).toEqual({ name: 'discover' })
    expect(seeAll.text()).toBe('See all')
  })

  it('only reads what Discover has stored and never starts a refresh', async () => {
    await mountShelf()

    expect(mocks.fetchDiscoveryOverview).toHaveBeenCalledTimes(1)
    expect(mocks.startDiscoveryRefresh).not.toHaveBeenCalled()
  })

  it('holds as many books as its rows allow, spread across them', async () => {
    mocks.fetchDiscoveryOverview.mockResolvedValue(overview({ suggestions: many(30) }))

    const oneRow = await mountShelf({ limit: 4, rows: 1 })
    expect(cardLinks(oneRow)).toHaveLength(4)
    expect(oneRow.findAll('[data-testid="shelf-band"]')).toHaveLength(1)

    const threeRows = await mountShelf({ limit: 4, rows: 3 })
    expect(cardLinks(threeRows)).toHaveLength(12)
    expect(threeRows.findAll('[data-testid="shelf-band"]').map((band) => band.findAll('[data-testid="discover-cover-card"]').length)).toEqual([
      4, 4, 4,
    ])
  })

  it('keeps to two rows on a narrow screen', async () => {
    mocks.wide.value = false
    mocks.fetchDiscoveryOverview.mockResolvedValue(overview({ suggestions: many(30) }))

    const wrapper = await mountShelf({ limit: 4, rows: 3 })

    expect(wrapper.findAll('[data-testid="shelf-band"]')).toHaveLength(2)
    expect(cardLinks(wrapper)).toHaveLength(8)
  })

  it.each([
    [
      'a reader who has finished nothing',
      overview({ suggestions: [], seeds: { total: 0, used: 0, pending: 0, unmatched: 0 }, lastRefreshedAt: null }),
      'Finish a book',
      false,
    ],
    [
      'finished books that were never looked up',
      overview({ suggestions: [], seeds: { total: 4, used: 0, pending: 4, unmatched: 0 }, lastRefreshedAt: null }),
      'have not been looked up yet',
      true,
    ],
    [
      'suggestions that are all in the library already',
      overview({ suggestions: [suggestion('2', { libraryBook: { id: 40, readStatus: null } })] }),
      'No suggestions outside your library',
      false,
    ],
  ])('explains an empty shelf for %s', async (_name, stored, message, linksToDiscover) => {
    mocks.fetchDiscoveryOverview.mockResolvedValue(stored)

    const wrapper = await mountShelf()

    const empty = wrapper.get('[data-testid="dashboard-suggestions-empty"]')
    expect(empty.text()).toContain(message)
    expect(empty.findComponent(RouterLinkStub).exists()).toBe(linksToDiscover)
    expect(cardLinks(wrapper)).toEqual([])
  })

  it('says when the suggestions could not load and loads them on retry', async () => {
    mocks.fetchDiscoveryOverview.mockRejectedValueOnce(new Error('500'))
    const wrapper = await mountShelf()

    const alert = wrapper.get('[role="alert"]')
    expect(alert.text()).toContain('Failed to load.')
    expect(cardLinks(wrapper)).toEqual([])

    await alert.get('button').trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(cardLinks(wrapper)).toHaveLength(2)
  })

  describe('about one finished book or one genre', () => {
    it('names the finished book and shows what its readers also enjoyed', async () => {
      const wrapper = await mountShelf({ title: 'Because You Read', group: { kind: 'because-you-read', position: 0 } })

      expect(wrapper.get('h2').text()).toBe('Because You Read Dune')
      expect(wrapper.get('h2').attributes('title')).toBe('Because You Read Dune')
      expect(cardLinks(wrapper)).toHaveLength(5)
      expect(cardLinks(wrapper)[0]).toBe('https://www.goodreads.com/book/show/grd1')
      expect(wrapper.get('h2 + span').text()).toBe('5')
      expect(wrapper.text()).toContain('Not in your library')
    })

    it('names the genre on a genre shelf', async () => {
      const wrapper = await mountShelf({ title: 'Suggested by Genre', group: { kind: 'suggested-genre', position: 0 } })

      expect(wrapper.get('h2').text()).toBe('Suggested Crime for You')
      expect(cardLinks(wrapper)).toHaveLength(6)
    })

    it('gives the second shelf of a kind the next book, from the same request', async () => {
      const first = await mountShelf({ title: 'Because You Read', group: { kind: 'because-you-read', position: 0 } })
      const second = await mountShelf({ title: 'Because You Read', group: { kind: 'because-you-read', position: 1 } })
      const genre = await mountShelf({ title: 'Suggested by Genre', group: { kind: 'suggested-genre', position: 0 } })

      expect([first, second, genre].map((wrapper) => wrapper.get('h2').text())).toEqual([
        'Because You Read Dune',
        'Because You Read Emma',
        'Suggested Crime for You',
      ])
      expect(mocks.fetchDiscoveryOverview).not.toHaveBeenCalled()
      expect(mocks.startDiscoveryRefresh).not.toHaveBeenCalled()
    })

    it('fills shelves that appear together from one request', async () => {
      const wrappers = [0, 1].map((position) =>
        mount(DashboardSuggestionsShelf, {
          props: { title: 'Because You Read', group: { kind: 'because-you-read' as const, position } },
          global: { stubs: { RouterLink: RouterLinkStub } },
        }),
      )
      mounted.push(...wrappers)
      await flushPromises()

      expect(mocks.fetchDiscoveryShelves).toHaveBeenCalledTimes(1)
      expect(wrappers.map((wrapper) => wrapper.get('h2').text())).toEqual(['Because You Read Dune', 'Because You Read Emma'])
    })

    it('holds as many books as its rows allow', async () => {
      mocks.fetchDiscoveryShelves.mockResolvedValue(groupShelves({ suggestedGenres: [{ genre: 'Crime', books: groupBooks('c', 30) }] }))

      const wrapper = await mountShelf({ title: 'Suggested by Genre', limit: 4, rows: 2, group: { kind: 'suggested-genre', position: 0 } })

      expect(cardLinks(wrapper)).toHaveLength(8)
      expect(wrapper.findAll('[data-testid="shelf-band"]')).toHaveLength(2)
    })

    it.each([
      ['because-you-read', 'Because You Read', 'No other finished book has enough new suggestions'],
      ['suggested-genre', 'Suggested by Genre', 'No other genre has enough new suggestions'],
    ] as const)('keeps its plain name and says so when there is no %s group for its place', async (kind, title, message) => {
      const wrapper = await mountShelf({ title, group: { kind, position: 4 } })

      expect(wrapper.get('h2').text()).toBe(title)
      const empty = wrapper.get('[data-testid="dashboard-suggestions-empty"]')
      expect(empty.text()).toContain(message)
      expect(empty.findComponent(RouterLinkStub).exists()).toBe(false)
    })

    it.each([
      ['a reader who has finished nothing', groupShelves({ becauseYouRead: [], finishedCount: 0, lastRefreshedAt: null }), 'Finish a book', false],
      ['finished books that were never looked up', groupShelves({ becauseYouRead: [], lastRefreshedAt: null }), 'have not been looked up yet', true],
    ])('explains an empty shelf for %s', async (_name, stored, message, linksToDiscover) => {
      mocks.fetchDiscoveryShelves.mockResolvedValue(stored)

      const wrapper = await mountShelf({ title: 'Because You Read', group: { kind: 'because-you-read', position: 0 } })

      const empty = wrapper.get('[data-testid="dashboard-suggestions-empty"]')
      expect(empty.text()).toContain(message)
      expect(empty.findComponent(RouterLinkStub).exists()).toBe(linksToDiscover)
    })

    it('says when its suggestions could not load and loads them on retry', async () => {
      mocks.fetchDiscoveryShelves.mockRejectedValueOnce(new Error('500'))
      const wrapper = await mountShelf({ title: 'Because You Read', group: { kind: 'because-you-read', position: 0 } })

      const alert = wrapper.get('[role="alert"]')
      expect(wrapper.get('h2').text()).toBe('Because You Read')

      await alert.get('button').trigger('click')
      await flushPromises()

      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
      expect(wrapper.get('h2').text()).toBe('Because You Read Dune')
    })
  })
})
