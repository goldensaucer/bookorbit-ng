import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, computed, ref } from 'vue'
import type { BookCard, BooksPage, ScanBooksAddedEvent } from '@bookorbit/types'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(url: string, init?: RequestInit) => Promise<unknown>>(),
  on: vi.fn<(event: string, handler: (event: ScanBooksAddedEvent) => void) => void>(),
}))

vi.mock('@/lib/api', () => ({ api: mocks.api }))
vi.mock('./useScanProgress', () => ({ getSocket: () => ({ on: mocks.on, off: vi.fn<() => void>() }) }))
vi.mock('@/features/book/composables/useBookProgressRefresh', () => ({ useBookProgressRefresh: () => {} }))

import { isBookPlaceholder } from '@/features/book/composables/useBookWindow'
import { useBookViewWindow } from '@/features/book/composables/useBookViewWindow'
import { SETTLE_DELAY_MS, useSettledScanCards } from './useSettledScanCards'
import { useLiveScanBooks } from './useLiveScanBooks'

interface Title {
  id: number
  name: string
  covers: number[]
}

function issue(id: number, title: Pick<Title, 'id' | 'name'>): BookCard {
  return {
    id,
    status: 'present',
    title: `${title.name} ${id}`,
    authors: [],
    seriesId: title.id,
    seriesName: title.name,
    files: [],
  } as unknown as BookCard
}

describe('a library page collapsed by title while a scan runs', () => {
  let titles: Title[]
  let scope: ReturnType<typeof effectScope>

  /** The server's listing: one card per title by name, counting its issues and showing the newest three. */
  function listing(page: number, size: number): BooksPage {
    const sorted = [...titles].sort((a, b) => a.name.localeCompare(b.name))
    return {
      items: sorted.slice(page * size, (page + 1) * size).map((title) => ({
        ...issue(title.covers[0]!, title),
        collapsedSeries: { bookCount: title.covers.length, readCount: 0, coverBookIds: title.covers.slice(0, 3), seriesLatestAddedAt: null },
      })),
      total: sorted.length,
      bookTotal: sorted.reduce((sum, title) => sum + title.covers.length, 0),
      page,
      size,
    }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    titles = Array.from({ length: 250 }, (_, index) => ({ id: index + 1, name: `Paper ${String(index + 1).padStart(3, '0')}`, covers: [index + 1] }))
    mocks.api.mockImplementation((_url, init) => {
      const { pagination } = JSON.parse(String(init?.body)) as { pagination: { page: number; size: number } }
      return Promise.resolve({ ok: true, json: () => Promise.resolve(listing(pagination.page, pagination.size)) })
    })
    scope = effectScope()
  })

  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  it('shows a new title at its place, and the new covers of one it has, with most cards still to load', async () => {
    const libraryId = ref<number | null>(1)
    const collapse = ref(true)
    const page = scope.run(() => {
      const win = useBookViewWindow({
        scopeId: libraryId,
        listEndpoint: (id) => `/api/v1/libraries/${id}/books`,
        bucketsEndpoint: (id) => `/api/v1/libraries/${id}/books/jump-buckets`,
        viewMode: ref('grid'),
        railEnabled: ref(false),
        collapseEnabled: collapse,
      })
      const { settleSoon } = useSettledScanCards({ libraryId, enabled: collapse, refresh: win.refreshShown })
      const allShown = computed(() => win.booksProxy.value.length >= win.total.value)
      useLiveScanBooks(libraryId, win.booksProxy, ref(0), collapse, allShown, settleSoon).start()
      return win
    })!
    await vi.advanceTimersByTimeAsync(0)
    page.handleRange(0, 20)
    const shown = (at: number) => page.slots.value[at] as BookCard
    const counts = () => [0, 1, 2].map((at) => [shown(at).seriesName, shown(at).collapsedSeries?.bookCount, shown(at).collapsedSeries?.coverBookIds])

    titles[0]!.covers = [900, 1]
    titles.push({ id: 900, name: 'Paper 001 Extra', covers: [902, 901] })
    const arrivals = [issue(900, titles[0]!), issue(901, titles[250]!), issue(902, titles[250]!)]
    const streamed = mocks.on.mock.calls.find(([event]) => event === 'scan:books:added')![1]
    streamed({ libraryId: 1, books: arrivals })
    await vi.advanceTimersByTimeAsync(0)

    expect(counts()).toEqual([
      ['Paper 001', 2, [1]],
      ['Paper 002', 1, [2]],
      ['Paper 003', 1, [3]],
    ])
    expect(page.total.value).toBe(250)

    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS)
    expect(counts()).toEqual([
      ['Paper 001', 2, [900, 1]],
      ['Paper 001 Extra', 2, [902, 901]],
      ['Paper 002', 1, [2]],
    ])
    expect(page.total.value).toBe(251)
    expect(page.slots.value).toHaveLength(251)
    expect(isBookPlaceholder(page.slots.value[150]!)).toBe(true)

    const requests = mocks.api.mock.calls.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mocks.api).toHaveBeenCalledTimes(requests)
  })
})
