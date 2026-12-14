import { computed, readonly, ref, watch, type Ref } from 'vue'

import type { BookCard, IssueYearRun, SeriesBookSort, SeriesDetail, SeriesUnitClass } from '@bookorbit/types'
import type { IssueMonthPaging } from '@/features/magazine/composables/useIssueMonthPaging'
import { fetchSeriesBooks } from '../api/series'
import { seriesHasMixedUnits } from '../lib/series-unit-label'
import type { SortDirection } from '../types/series'

const PAGE_SIZE = 50
/** Pages fetched at once when the reader jumps ahead past what has loaded. */
const JUMP_PAGE_CONCURRENCY = 4
type LoadOptions = {
  reset?: boolean
  keepPreviousData?: boolean
}

type SeriesDetailOptions = {
  /** Lets a long newspaper list one month at a time. Without it every series lists its whole run. */
  monthPaging?: IssueMonthPaging
}

export function useSeriesDetail(seriesId: Ref<number | null>, { monthPaging }: SeriesDetailOptions = {}) {
  const seriesInfo = ref<SeriesDetail | null>(null)
  const items = ref<BookCard[]>([])
  const total = ref(0)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const notFound = ref(false)
  /** A magazine's issues as year runs over the whole listing, from the first page of the issue order. */
  const issueYears = ref<IssueYearRun[] | null>(null)

  const sort = ref<SeriesBookSort>('seriesIndex')
  /** The direction the reader chose, or null for the series' own: the server opens a magazine on its newest issue. */
  const chosenOrder = ref<SortDirection | null>(null)
  /** The direction the server listed the loaded pages in. */
  const listedOrder = ref<SortDirection>('asc')
  const order = computed<SortDirection>({
    get: () => chosenOrder.value ?? listedOrder.value,
    set: (direction) => {
      chosenOrder.value = direction
    },
  })
  const libraryId = ref<number | null>(null)
  /** The kind tab: volumes or chapters, or null for every book. */
  const unit = ref<SeriesUnitClass | null>(null)

  const page = ref(0)
  const hasMore = computed(() => items.value.length < total.value)
  const unitCounts = computed(() => seriesInfo.value?.unitCounts ?? null)
  const hasUnitTabs = computed(() => seriesHasMixedUnits(unitCounts.value))

  watch(seriesId, () => {
    unit.value = null
  })

  // The counts ignore the kind filter, so they still say when a library switch has left the series
  // with one kind; a filter on a tab that no longer shows would hide books with no way back.
  watch(seriesInfo, (info) => {
    if (info && unit.value !== null && !seriesHasMixedUnits(info.unitCounts)) unit.value = null
  })

  let requestToken = 0

  /** The listing a month belongs to: a month of one library or kind may hold nothing in another. */
  function monthScope(): string {
    return [seriesId.value, libraryId.value, unit.value].join('|')
  }

  function fetchPage(currentSeriesId: number, requestPage: number) {
    // The first page names the month the reader picked, if any; the rest follow the month it listed.
    const period = requestPage === 0 ? monthPaging?.chosenIn(monthScope()) : monthPaging?.period.value
    return fetchSeriesBooks(currentSeriesId, {
      page: requestPage,
      size: PAGE_SIZE,
      sort: sort.value,
      // The first page may leave the direction to the server; the rest follow the one it chose.
      ...(requestPage === 0 && chosenOrder.value === null ? {} : { order: order.value }),
      libraryId: libraryId.value,
      collapseLinked: true,
      unit: unit.value,
      ...(requestPage === 0 ? { withIssueYears: true } : {}),
      ...(monthPaging && requestPage === 0 ? { withIssueMonths: true } : {}),
      ...(period ? { issuePeriod: period } : {}),
    })
  }

  function whenIdle(): Promise<void> {
    if (!loading.value) return Promise.resolve()
    return new Promise((resolve) => {
      const stop = watch(loading, (busy) => {
        if (busy) return
        stop()
        resolve()
      })
    })
  }

  async function load(input: boolean | LoadOptions = false): Promise<void> {
    const reset = typeof input === 'boolean' ? input : Boolean(input.reset)
    const keepPreviousData = typeof input === 'boolean' ? false : Boolean(input.keepPreviousData)
    const currentSeriesId = seriesId.value
    if (currentSeriesId == null) {
      requestToken++
      loading.value = false
      error.value = null
      notFound.value = true
      page.value = 0
      items.value = []
      seriesInfo.value = null
      issueYears.value = null
      monthPaging?.listed(monthScope(), null)
      total.value = 0
      return
    }
    if (!reset && loading.value) return
    if (!reset && !hasMore.value) return
    const requestPage = reset ? 0 : page.value

    const token = ++requestToken
    loading.value = true
    error.value = null

    if (reset) {
      notFound.value = false
      page.value = 0
      if (!keepPreviousData) {
        items.value = []
        seriesInfo.value = null
        issueYears.value = null
        monthPaging?.listed(monthScope(), null)
        total.value = 0
      }
    }

    try {
      const data = await fetchPage(currentSeriesId, requestPage)

      if (token !== requestToken) return

      items.value = reset ? data.items : [...items.value, ...data.items]
      if (reset) {
        issueYears.value = data.issueYears ?? null
        monthPaging?.listed(monthScope(), data)
        listedOrder.value = data.order ?? chosenOrder.value ?? 'asc'
      }
      total.value = data.total
      seriesInfo.value = data.seriesInfo
      page.value = requestPage + 1
    } catch (err) {
      if (token !== requestToken) return
      if (err instanceof Error && err.message.includes('404')) {
        notFound.value = true
      } else {
        error.value = err instanceof Error ? err.message : 'Failed to load series'
      }
    } finally {
      if (token === requestToken) loading.value = false
    }
  }

  /**
   * Loads every page up to the one holding `index`, or the last book, a few at a time, so a jump far
   * down a long run does not wait on one page after another. Resolves whether that book is loaded.
   */
  async function loadThrough(index: number): Promise<boolean> {
    await whenIdle()
    const currentSeriesId = seriesId.value
    const target = Math.min(index, total.value - 1)
    if (currentSeriesId == null || target < 0) return false
    if (target < items.value.length) return true

    const lastPage = Math.floor(target / PAGE_SIZE)
    const token = ++requestToken
    loading.value = true
    error.value = null
    try {
      while (page.value <= lastPage) {
        const batch = Array.from({ length: Math.min(JUMP_PAGE_CONCURRENCY, lastPage - page.value + 1) }, (_, offset) => page.value + offset)
        const pages = await Promise.all(batch.map((requestPage) => fetchPage(currentSeriesId, requestPage)))
        if (token !== requestToken) return false
        items.value = [...items.value, ...pages.flatMap((data) => data.items)]
        const last = pages.at(-1)!
        total.value = last.total
        seriesInfo.value = last.seriesInfo
        page.value = batch.at(-1)! + 1
      }
    } catch (err) {
      if (token !== requestToken) return false
      error.value = err instanceof Error ? err.message : 'Failed to load series'
      return false
    } finally {
      if (token === requestToken) loading.value = false
    }
    return target < items.value.length
  }

  return {
    seriesInfo,
    items,
    total,
    loading,
    error,
    notFound,
    hasMore,
    issueYears,
    sort,
    order,
    chosenOrder: readonly(chosenOrder),
    libraryId,
    unit,
    unitCounts,
    hasUnitTabs,
    load,
    loadThrough,
  }
}
