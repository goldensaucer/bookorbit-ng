import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { BookCard, IssueMonths, SeriesBooksPage } from '@bookorbit/types'

vi.mock('../api/series', () => ({
  fetchSeriesBooks: vi.fn<typeof import('../api/series').fetchSeriesBooks>(),
}))

import { useIssueMonthPaging } from '@/features/magazine/composables/useIssueMonthPaging'
import { fetchSeriesBooks } from '../api/series'
import { useSeriesDetail } from './useSeriesDetail'

const mockFetchSeriesBooks = vi.mocked(fetchSeriesBooks)

const run: IssueMonths = {
  months: [
    { year: 2025, month: 10, count: 27 },
    { year: 2025, month: 11, count: 120 },
  ],
  undated: 0,
}
const info = { id: 42, name: 'The Courier', bookCount: 147, readCount: 0, authors: [], possibleGaps: [], expectedBookCount: null, isMagazine: true }

/** A server that lists a long newspaper a month at a time, opening on November. */
function serveMonths() {
  mockFetchSeriesBooks.mockImplementation(async (_seriesId, params) => {
    const period = params.issuePeriod ?? '2025-11'
    const count = run.months.find(({ year, month }) => `${year}-${month}` === period)?.count ?? 0
    const page: SeriesBooksPage = {
      items: Array.from({ length: Math.min(50, count - params.page * 50) }, (_, offset) => ({ id: params.page * 50 + offset }) as BookCard),
      total: count,
      page: params.page,
      size: 50,
      order: 'desc',
      seriesInfo: { ...info, isNewspaper: true },
      issuePeriod: period,
      ...(params.page === 0 && params.withIssueMonths ? { issueMonths: run } : {}),
    }
    return page
  })
}

function requests() {
  return mockFetchSeriesBooks.mock.calls.map(([, params]) => params)
}

describe('useSeriesDetail with month paging', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('asks the first page for months, names none, and takes the month the server opened on', async () => {
    serveMonths()
    const monthPaging = useIssueMonthPaging()
    const { load, total } = useSeriesDetail(ref(42), { monthPaging })

    await load(true)

    expect(requests()[0]).toMatchObject({ page: 0, withIssueYears: true, withIssueMonths: true })
    expect(requests()[0]).not.toHaveProperty('issuePeriod')
    expect(monthPaging.issueMonths.value).toEqual(run)
    expect(monthPaging.period.value).toBe('2025-11')
    expect(total.value).toBe(120)
  })

  it('follows the listed month on later pages, without asking for the months again', async () => {
    serveMonths()
    const monthPaging = useIssueMonthPaging()
    const { load, items } = useSeriesDetail(ref(42), { monthPaging })

    await load(true)
    await load()

    expect(requests()[1]).toMatchObject({ page: 1, issuePeriod: '2025-11' })
    expect(requests()[1]).not.toHaveProperty('withIssueMonths')
    expect(items.value).toHaveLength(100)
    expect(monthPaging.issueMonths.value).toEqual(run)
  })

  it('lists the month the reader picks from its first page, keeping the bar while it loads', async () => {
    serveMonths()
    const monthPaging = useIssueMonthPaging()
    const { load, items, total } = useSeriesDetail(ref(42), { monthPaging })
    await load(true)

    monthPaging.choose('2025-10')
    const loading = load({ reset: true, keepPreviousData: true })
    expect(monthPaging.issueMonths.value).toEqual(run)
    await loading

    expect(requests().at(-1)).toMatchObject({ page: 0, issuePeriod: '2025-10', withIssueMonths: true })
    expect(monthPaging.period.value).toBe('2025-10')
    expect([items.value.length, total.value]).toEqual([27, 27])
  })

  it('drops the picked month when the library or the kind changes, so the server opens the listing afresh', async () => {
    serveMonths()
    const monthPaging = useIssueMonthPaging()
    const { load, libraryId } = useSeriesDetail(ref(42), { monthPaging })
    await load(true)
    monthPaging.choose('2025-10')
    await load({ reset: true, keepPreviousData: true })

    libraryId.value = 3
    await load({ reset: true, keepPreviousData: true })

    expect(requests().at(-1)).toMatchObject({ page: 0, libraryId: 3 })
    expect(requests().at(-1)).not.toHaveProperty('issuePeriod')
  })

  it('keeps the picked month through a change of sort or direction', async () => {
    serveMonths()
    const monthPaging = useIssueMonthPaging()
    const { load, sort, order } = useSeriesDetail(ref(42), { monthPaging })
    await load(true)
    monthPaging.choose('2025-10')

    sort.value = 'title'
    order.value = 'asc'
    await load({ reset: true, keepPreviousData: true })

    expect(requests().at(-1)).toMatchObject({ sort: 'title', order: 'asc', issuePeriod: '2025-10' })
  })

  it('clears the months for a series that lists whole, and when there is no series', async () => {
    serveMonths()
    const seriesId = ref<number | null>(42)
    const monthPaging = useIssueMonthPaging()
    const { load } = useSeriesDetail(seriesId, { monthPaging })
    await load(true)

    mockFetchSeriesBooks.mockResolvedValue({ items: [], total: 0, page: 0, size: 50, seriesInfo: info })
    await load(true)
    expect([monthPaging.issueMonths.value, monthPaging.period.value]).toEqual([null, null])

    serveMonths()
    await load(true)
    seriesId.value = null
    await load(true)
    expect([monthPaging.issueMonths.value, monthPaging.period.value]).toEqual([null, null])
  })

  it('asks for no months where the page does not page by month', async () => {
    serveMonths()
    const { load } = useSeriesDetail(ref(42))

    await load(true)
    await load()

    expect(requests()[0]).not.toHaveProperty('withIssueMonths')
    expect(requests()[1]).not.toHaveProperty('issuePeriod')
  })
})
