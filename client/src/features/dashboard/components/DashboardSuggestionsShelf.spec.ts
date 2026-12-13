import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import type { DiscoveryOverview, DiscoverySuggestion } from '@bookorbit/types'

const mocks = vi.hoisted(() => ({
  fetchDiscoveryOverview: vi.fn<() => Promise<DiscoveryOverview>>(),
  startDiscoveryRefresh: vi.fn<() => Promise<unknown>>(),
  wide: { value: true },
}))

vi.mock('@/features/discover/api/discover.api', () => ({
  fetchDiscoveryOverview: mocks.fetchDiscoveryOverview,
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

async function mountShelf(props: { limit?: number; rows?: number } = {}) {
  const wrapper = mount(DashboardSuggestionsShelf, {
    props: { title: 'Suggested for You', ...props },
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
  return wrapper
}

function cardLinks(wrapper: Awaited<ReturnType<typeof mountShelf>>) {
  return wrapper.findAll('[data-testid="discover-cover-card"] a').map((link) => link.attributes('href'))
}

function many(count: number): DiscoverySuggestion[] {
  return Array.from({ length: count }, (_, index) => suggestion(String(index + 1)))
}

describe('DashboardSuggestionsShelf', () => {
  beforeEach(() => {
    mocks.wide.value = true
    mocks.fetchDiscoveryOverview.mockReset().mockResolvedValue(overview())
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
})
