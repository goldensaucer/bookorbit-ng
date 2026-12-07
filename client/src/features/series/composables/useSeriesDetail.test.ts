import { describe, it, expect, vi, beforeEach } from 'vitest'
import { nextTick, ref } from 'vue'
import type { BookCard, IssueYearRun, SeriesBooksPage, SeriesDetail } from '@bookorbit/types'

vi.mock('../api/series', () => ({
  fetchSeriesBooks: vi.fn<typeof import('../api/series').fetchSeriesBooks>(),
}))

import { fetchSeriesBooks } from '../api/series'
import { useSeriesDetail } from './useSeriesDetail'

const mockFetchSeriesBooks = vi.mocked(fetchSeriesBooks)

describe('useSeriesDetail', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('initializes with empty state', () => {
    const seriesId = ref(42)
    const { seriesInfo, items, total, loading, error, notFound, hasMore } = useSeriesDetail(seriesId)

    expect(seriesInfo.value).toBeNull()
    expect(items.value).toEqual([])
    expect(total.value).toBe(0)
    expect(loading.value).toBe(false)
    expect(error.value).toBeNull()
    expect(notFound.value).toBe(false)
    expect(hasMore.value).toBe(false)
  })

  it('loads series detail and books', async () => {
    const seriesId = ref(42)
    mockFetchSeriesBooks.mockResolvedValue({
      items: [{ id: 1, title: 'Dune' } as BookCard],
      total: 1,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'Dune', bookCount: 6, readCount: 2, authors: ['Frank Herbert'], possibleGaps: [3], expectedBookCount: null },
    })

    const { seriesInfo, items, total, load } = useSeriesDetail(seriesId)
    await load(true)

    expect(seriesInfo.value?.name).toBe('Dune')
    expect(seriesInfo.value?.possibleGaps).toEqual([3])
    expect(items.value).toHaveLength(1)
    expect(total.value).toBe(1)
  })

  it('sets notFound on 404 error', async () => {
    const seriesId = ref(42)
    mockFetchSeriesBooks.mockRejectedValue(new Error('404: Not Found'))

    const { notFound, error, load } = useSeriesDetail(seriesId)
    await load(true)

    expect(notFound.value).toBe(true)
    expect(error.value).toBeNull()
  })

  it('sets error on non-404 errors', async () => {
    const seriesId = ref(42)
    mockFetchSeriesBooks.mockRejectedValue(new Error('500: Server Error'))

    const { notFound, error, load } = useSeriesDetail(seriesId)
    await load(true)

    expect(notFound.value).toBe(false)
    expect(error.value).toBe('500: Server Error')
  })

  it('does not load when seriesId is missing', async () => {
    const seriesId = ref<number | null>(null)
    const { notFound, load } = useSeriesDetail(seriesId)
    await load(true)

    expect(mockFetchSeriesBooks).not.toHaveBeenCalled()
    expect(notFound.value).toBe(true)
  })

  it('clears state and ignores stale responses when seriesId becomes missing', async () => {
    const seriesId = ref<number | null>(42)
    let resolveLoad!: (v: SeriesBooksPage) => void
    mockFetchSeriesBooks.mockImplementation(
      () =>
        new Promise<SeriesBooksPage>((resolve) => {
          resolveLoad = resolve
        }),
    )

    const { items, seriesInfo, total, loading, notFound, load } = useSeriesDetail(seriesId)
    const pendingLoad = load(true)

    seriesId.value = null
    await load(true)

    expect(items.value).toEqual([])
    expect(seriesInfo.value).toBeNull()
    expect(total.value).toBe(0)
    expect(loading.value).toBe(false)
    expect(notFound.value).toBe(true)

    resolveLoad({
      items: [{ id: 1 } as BookCard],
      total: 1,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'Stale', bookCount: 1, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
    })
    await pendingLoad

    expect(items.value).toEqual([])
    expect(seriesInfo.value).toBeNull()
  })

  it('appends books on subsequent loads', async () => {
    const seriesId = ref(42)
    mockFetchSeriesBooks
      .mockResolvedValueOnce({
        items: [{ id: 1 } as BookCard],
        total: 2,
        page: 0,
        size: 50,
        seriesInfo: { id: 42, name: 'Test', bookCount: 2, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
      })
      .mockResolvedValueOnce({
        items: [{ id: 2 } as BookCard],
        total: 2,
        page: 1,
        size: 50,
        seriesInfo: { id: 42, name: 'Test', bookCount: 2, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
      })

    const { items, load } = useSeriesDetail(seriesId)
    await load(true)
    await load()

    expect(items.value).toHaveLength(2)
  })

  it('resets notFound on fresh load', async () => {
    const seriesId = ref(42)
    mockFetchSeriesBooks.mockRejectedValue(new Error('404: Not Found'))

    const { notFound, load } = useSeriesDetail(seriesId)
    await load(true)
    expect(notFound.value).toBe(true)

    seriesId.value = 43
    mockFetchSeriesBooks.mockResolvedValue({
      items: [],
      total: 0,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'Found', bookCount: 0, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
    })

    await load(true)
    expect(notFound.value).toBe(false)
  })

  it('clears seriesInfo and total on reset', async () => {
    const seriesId = ref(42)
    mockFetchSeriesBooks.mockResolvedValue({
      items: [{ id: 1 } as BookCard],
      total: 5,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'Test', bookCount: 5, readCount: 2, authors: ['Author'], possibleGaps: [], expectedBookCount: null },
    })

    const { seriesInfo, total, load } = useSeriesDetail(seriesId)
    await load(true)
    expect(seriesInfo.value?.name).toBe('Test')
    expect(total.value).toBe(5)

    let resolveLoad!: (v: SeriesBooksPage) => void
    mockFetchSeriesBooks.mockImplementation(
      () =>
        new Promise<SeriesBooksPage>((resolve) => {
          resolveLoad = resolve
        }),
    )

    const pendingLoad = load(true)
    expect(seriesInfo.value).toBeNull()
    expect(total.value).toBe(0)

    resolveLoad({
      items: [],
      total: 0,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'New', bookCount: 0, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
    })
    await pendingLoad
  })

  it('keeps previous seriesInfo and total during preserve reset', async () => {
    const seriesId = ref(42)
    mockFetchSeriesBooks.mockResolvedValue({
      items: [{ id: 1 } as BookCard],
      total: 5,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'Test', bookCount: 5, readCount: 2, authors: ['Author'], possibleGaps: [], expectedBookCount: null },
    })

    const { seriesInfo, total, load } = useSeriesDetail(seriesId)
    await load(true)
    expect(seriesInfo.value?.name).toBe('Test')
    expect(total.value).toBe(5)

    let resolveLoad!: (v: SeriesBooksPage) => void
    mockFetchSeriesBooks.mockImplementation(
      () =>
        new Promise<SeriesBooksPage>((resolve) => {
          resolveLoad = resolve
        }),
    )

    const pendingLoad = load({ reset: true, keepPreviousData: true })
    expect(seriesInfo.value?.name).toBe('Test')
    expect(total.value).toBe(5)

    resolveLoad({
      items: [],
      total: 0,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'New', bookCount: 0, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
    })
    await pendingLoad
  })

  it('passes sort/order/libraryId to fetch', async () => {
    const seriesId = ref(42)
    mockFetchSeriesBooks.mockResolvedValue({
      items: [],
      total: 0,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'Test', bookCount: 0, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
    })

    const { sort, order, libraryId, load } = useSeriesDetail(seriesId)
    sort.value = 'title'
    order.value = 'desc'
    libraryId.value = 3

    await load(true)

    expect(mockFetchSeriesBooks).toHaveBeenCalledWith(42, {
      page: 0,
      size: 50,
      sort: 'title',
      order: 'desc',
      libraryId: 3,
      collapseLinked: true,
      unit: null,
      withIssueYears: true,
    })
  })

  describe('direction', () => {
    const info = { id: 42, name: 'Wired', bookCount: 120, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null }
    const pageOf = (requestPage: number, order?: 'asc' | 'desc'): SeriesBooksPage => ({
      items: Array.from({ length: 50 }, (_, offset) => ({ id: requestPage * 50 + offset }) as BookCard),
      total: 120,
      page: requestPage,
      size: 50,
      seriesInfo: info,
      ...(order ? { order } : {}),
    })

    it("leaves the first page's direction to the server, and asks later pages in the one it chose", async () => {
      mockFetchSeriesBooks.mockImplementation(async (_seriesId, params) => pageOf(params.page, params.order ?? 'desc'))
      const { order, chosenOrder, load } = useSeriesDetail(ref(42))

      await load(true)
      await load()

      const [first, second] = mockFetchSeriesBooks.mock.calls.map(([, params]) => params)
      expect(first).not.toHaveProperty('order')
      expect(first).toMatchObject({ page: 0, withIssueYears: true })
      expect(second).toMatchObject({ page: 1, order: 'desc' })
      expect(second).not.toHaveProperty('withIssueYears')
      expect(order.value).toBe('desc')
      expect(chosenOrder.value).toBeNull()
    })

    it('asks every page in the direction the reader chose', async () => {
      mockFetchSeriesBooks.mockImplementation(async (_seriesId, params) => pageOf(params.page, params.order))
      const { order, chosenOrder, load } = useSeriesDetail(ref(42))

      order.value = 'asc'
      await load(true)

      expect(chosenOrder.value).toBe('asc')
      expect(mockFetchSeriesBooks.mock.calls[0]![1]).toMatchObject({ page: 0, order: 'asc' })
      expect(order.value).toBe('asc')
    })

    it('reads a server that names no direction as ascending', async () => {
      mockFetchSeriesBooks.mockResolvedValue(pageOf(0))
      const { order, load } = useSeriesDetail(ref(42))

      await load(true)

      expect(order.value).toBe('asc')
    })
  })

  describe('kind tabs', () => {
    function page(seriesInfo: Partial<SeriesDetail> = {}): SeriesBooksPage {
      return {
        items: [],
        total: 0,
        page: 0,
        size: 50,
        seriesInfo: { id: 42, name: 'Harbor', bookCount: 30, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null, ...seriesInfo },
      }
    }

    it('sends the chosen kind', async () => {
      mockFetchSeriesBooks.mockResolvedValue(page({ unitCounts: { volume: 10, chapter: 20, issue: 0 } }))
      const { unit, load } = useSeriesDetail(ref(42))

      unit.value = 'chapter'
      await load(true)

      expect(mockFetchSeriesBooks).toHaveBeenLastCalledWith(42, expect.objectContaining({ page: 0, unit: 'chapter' }))
    })

    it('offers the tabs only while the series holds both kinds', async () => {
      mockFetchSeriesBooks.mockResolvedValueOnce(page({ unitCounts: { volume: 10, chapter: 0, issue: 16 } }))
      const { hasUnitTabs, unitCounts, load } = useSeriesDetail(ref(42))

      await load(true)
      expect(hasUnitTabs.value).toBe(true)
      expect(unitCounts.value).toEqual({ volume: 10, chapter: 0, issue: 16 })

      mockFetchSeriesBooks.mockResolvedValueOnce(page({ unitCounts: { volume: 10, chapter: 0, issue: 0 } }))
      await load(true)
      expect(hasUnitTabs.value).toBe(false)
    })

    it('hides the tabs for a server that sends no unit counts', async () => {
      mockFetchSeriesBooks.mockResolvedValueOnce(page())
      const { hasUnitTabs, load } = useSeriesDetail(ref(42))

      await load(true)

      expect(hasUnitTabs.value).toBe(false)
    })

    it('drops the filter once the series no longer holds both kinds', async () => {
      mockFetchSeriesBooks.mockResolvedValueOnce(page({ unitCounts: { volume: 10, chapter: 0, issue: 0 } }))
      const { unit, load } = useSeriesDetail(ref(42))

      unit.value = 'chapter'
      await load(true)
      await nextTick()

      expect(unit.value).toBeNull()
    })

    it('keeps the filter while both kinds remain', async () => {
      mockFetchSeriesBooks.mockResolvedValueOnce(page({ unitCounts: { volume: 10, chapter: 20, issue: 0 } }))
      const { unit, load } = useSeriesDetail(ref(42))

      unit.value = 'volume'
      await load(true)
      await nextTick()

      expect(unit.value).toBe('volume')
    })

    it('goes back to every book when the series changes', async () => {
      const seriesId = ref(42)
      const { unit } = useSeriesDetail(seriesId)

      unit.value = 'chapter'
      seriesId.value = 43
      await nextTick()

      expect(unit.value).toBeNull()
    })
  })

  it('discards stale response when a reset supersedes an in-flight load', async () => {
    const seriesId = ref(42)
    let resolveFirst!: (v: SeriesBooksPage) => void
    let resolveSecond!: (v: SeriesBooksPage) => void
    mockFetchSeriesBooks
      .mockImplementationOnce(
        () =>
          new Promise<SeriesBooksPage>((resolve) => {
            resolveFirst = resolve
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<SeriesBooksPage>((resolve) => {
            resolveSecond = resolve
          }),
      )

    const { items, seriesInfo, load } = useSeriesDetail(seriesId)

    const firstLoad = load(true)
    const resetLoad = load(true)

    resolveSecond!({
      items: [{ id: 2 } as BookCard],
      total: 1,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'Fresh', bookCount: 1, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
    })
    await resetLoad

    resolveFirst!({
      items: [{ id: 1 } as BookCard],
      total: 1,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'Stale', bookCount: 999, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
    })
    await firstLoad

    expect(items.value).toHaveLength(1)
    expect(items.value[0]!.id).toBe(2)
    expect(seriesInfo.value?.name).toBe('Fresh')
  })

  it('discards stale error when superseded by newer request', async () => {
    const seriesId = ref(42)
    let resolveSecond!: (v: SeriesBooksPage) => void
    mockFetchSeriesBooks
      .mockImplementationOnce(
        () =>
          new Promise<SeriesBooksPage>((_, reject) => {
            setTimeout(() => reject(new Error('Stale error')), 10)
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<SeriesBooksPage>((resolve) => {
            resolveSecond = resolve
          }),
      )

    const { error, items, load } = useSeriesDetail(seriesId)

    const firstLoad = load(true)
    const resetLoad = load(true)

    resolveSecond!({
      items: [{ id: 1 } as BookCard],
      total: 1,
      page: 0,
      size: 50,
      seriesInfo: { id: 42, name: 'OK', bookCount: 1, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null },
    })
    await resetLoad
    await firstLoad

    expect(error.value).toBeNull()
    expect(items.value[0]!.id).toBe(1)
  })

  describe('magazine year runs and jumping ahead', () => {
    const info = { id: 42, name: 'Wired', bookCount: 500, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null }
    const runs: IssueYearRun[] = [
      { year: 2026, start: 0, count: 12 },
      { year: 2025, start: 12, count: 488 },
    ]

    function pageOf(requestPage: number, total = 500, issueYears?: IssueYearRun[]): SeriesBooksPage {
      const items = Array.from(
        { length: Math.max(0, Math.min(50, total - requestPage * 50)) },
        (_, offset) => ({ id: requestPage * 50 + offset }) as BookCard,
      )
      return { items, total, page: requestPage, size: 50, seriesInfo: info, ...(issueYears ? { issueYears } : {}) }
    }

    function serveByPage() {
      mockFetchSeriesBooks.mockImplementation(async (_seriesId, params) => pageOf(params.page ?? 0, 500, params.page === 0 ? runs : undefined))
    }

    it('keeps the runs from the first page until the next reset', async () => {
      serveByPage()
      const { issueYears, load } = useSeriesDetail(ref(42))

      await load(true)
      await load()
      expect(issueYears.value).toEqual(runs)

      mockFetchSeriesBooks.mockImplementation(async () => pageOf(0, 0))
      await load(true)
      expect(issueYears.value).toBeNull()
    })

    it('loads every page through an issue, four at a time, in order', async () => {
      serveByPage()
      const { items, loading, load, loadThrough } = useSeriesDetail(ref(42))
      await load(true)
      mockFetchSeriesBooks.mockClear()

      await expect(loadThrough(420)).resolves.toBe(true)

      expect(mockFetchSeriesBooks.mock.calls.map(([, params]) => params.page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
      expect(items.value).toHaveLength(450)
      expect(items.value.map((book) => book.id)).toEqual(Array.from({ length: 450 }, (_, index) => index))
      expect(loading.value).toBe(false)
    })

    it('fetches nothing for an issue already loaded', async () => {
      serveByPage()
      const { load, loadThrough } = useSeriesDetail(ref(42))
      await load(true)
      mockFetchSeriesBooks.mockClear()

      await expect(loadThrough(49)).resolves.toBe(true)
      expect(mockFetchSeriesBooks).not.toHaveBeenCalled()
    })

    it('stops at the last issue when asked to load past it', async () => {
      serveByPage()
      const { items, load, loadThrough } = useSeriesDetail(ref(42))
      await load(true)
      mockFetchSeriesBooks.mockClear()

      await expect(loadThrough(9_000)).resolves.toBe(true)
      expect(mockFetchSeriesBooks.mock.calls.map(([, params]) => params.page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
      expect(items.value).toHaveLength(500)
    })

    it('waits for a load in flight, and gives way to a reset', async () => {
      serveByPage()
      const { items, load, loadThrough } = useSeriesDetail(ref(42))
      await load(true)

      let releaseSecondPage!: () => void
      mockFetchSeriesBooks.mockImplementationOnce(
        (_seriesId, params) => new Promise((resolve) => (releaseSecondPage = () => resolve(pageOf(params.page ?? 0)))),
      )
      const scrolling = load()
      const jumping = loadThrough(160)
      releaseSecondPage()
      await scrolling

      let releaseJump!: () => void
      mockFetchSeriesBooks.mockImplementationOnce(
        (_seriesId, params) => new Promise((resolve) => (releaseJump = () => resolve(pageOf(params.page ?? 0)))),
      )
      await vi.waitFor(() => expect(releaseJump).toBeTypeOf('function'))
      const reset = load({ reset: true, keepPreviousData: true })
      releaseJump()

      await expect(jumping).resolves.toBe(false)
      await reset
      expect(items.value).toHaveLength(50)
    })
  })
})
