import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, inject, nextTick, reactive, ref, type PropType } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import type { BookCard, IssueMonths, SeriesDetail } from '@bookorbit/types'
import type { IssueMonthPaging } from '@/features/magazine/composables/useIssueMonthPaging'
import { ISSUE_WEEKDAY_LABELS_KEY } from '@/features/magazine/lib/issue-label'
import IssueMonthBar from '@/features/magazine/components/IssueMonthBar.vue'
import MagazineIssueGapPanel from '@/features/magazine/components/MagazineIssueGapPanel.vue'
import MagazineIssueSuggestionPanel from '@/features/magazine/components/MagazineIssueSuggestionPanel.vue'
import SeriesDetailView from './SeriesDetailView.vue'

class MockIntersectionObserver {
  observe = vi.fn<(target: Element) => void>()
  unobserve = vi.fn<(target: Element) => void>()
  disconnect = vi.fn<() => void>()
  takeRecords = vi.fn<() => IntersectionObserverEntry[]>(() => [])
}

const mocks = vi.hoisted(() => ({
  loadBooks: vi.fn<(input?: unknown) => Promise<void>>(),
  seriesInfo: null as unknown as { value: SeriesDetail | null },
  items: null as unknown as { value: BookCard[] },
  monthPaging: null as IssueMonthPaging | null,
  fetchSeriesBooks: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  api: vi.fn<(url: string) => Promise<{ ok: boolean }>>(),
  canEdit: false,
}))

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => reactive({ params: { seriesId: '42' }, query: {} }),
  useRouter: () => ({ push: vi.fn<() => Promise<void>>() }),
}))
vi.mock('@/features/auth/composables/usePermissions', () => ({ usePermissions: () => ({ hasPermission: () => true }) }))
vi.mock('@/features/library/composables/useLibraryPermissions', () => ({
  useLibraryPermissions: () => ({ hasLibraryPermission: () => false, hasPermissionInAnyLibrary: () => mocks.canEdit }),
}))
vi.mock('@/features/book/composables/useBookNavigation', () => ({ useBookNavigation: () => ({ setBookContext: vi.fn<() => void>() }) }))
vi.mock('@/features/book/composables/useCoverVersions', () => ({ useCoverVersions: () => ({ coverUrl: (bookId: number) => `/covers/${bookId}` }) }))
vi.mock('@/composables/useDisplaySettings', () => ({ useDisplaySettings: () => ({ portraitCoverSize: ref(160), gridGap: ref(16) }) }))
vi.mock('@/features/library/composables/useLibraries', () => ({
  useLibraries: () => ({ libraries: ref([]), fetchLibraries: async () => {} }),
}))
vi.mock('@/features/settings/composables/useAppInfo', () => ({
  useAppInfo: () => ({ ensureAppInfo: async () => {}, supportsFeature: () => false }),
}))
vi.mock('@/composables/usePageTitle', () => ({ usePageTitle: () => undefined }))
vi.mock('@/features/book/composables/useSafeHtml', () => ({ useSafeHtml: () => ref('') }))
vi.mock('../api/series', () => ({ fetchSeriesBooks: (...args: unknown[]) => mocks.fetchSeriesBooks(...args) }))
vi.mock('@/lib/api', () => ({ api: (url: string) => mocks.api(url) }))
vi.mock('@/features/book/composables/useCawpileSetting', () => ({ useCawpileSetting: () => ({ enabled: { value: false } }) }))
vi.mock('../composables/useSeriesDetail', () => ({
  useSeriesDetail: (_seriesId: unknown, options: { monthPaging?: IssueMonthPaging } = {}) => {
    mocks.monthPaging = options.monthPaging ?? null
    return {
      seriesInfo: mocks.seriesInfo,
      items: mocks.items,
      total: computed(() => mocks.items.value.length),
      loading: ref(false),
      error: ref(null),
      notFound: ref(false),
      hasMore: ref(false),
      sort: ref('seriesIndex'),
      order: ref('desc'),
      chosenOrder: ref(null),
      libraryId: ref(null),
      unit: ref(null),
      unitCounts: computed(() => null),
      hasUnitTabs: computed(() => false),
      load: mocks.loadBooks,
      issueYears: ref(null),
      loadThrough: async () => true,
    }
  },
}))

const run: IssueMonths = {
  months: [
    { year: 2025, month: 10, count: 27 },
    { year: 2025, month: 11, count: 120 },
  ],
  undated: 0,
}

function issue(id: number, issueDate: string): BookCard {
  return {
    id,
    libraryId: 1,
    title: `The Courier - ${issueDate}`,
    authors: [],
    files: [{ id, format: 'pdf', role: 'primary', sizeBytes: null }],
    genres: [],
    magazineIssue: { issueDate, precision: 'day', issueNumber: null, issueVolume: null, kind: 'regular', label: issueDate, source: 'path' },
  } as unknown as BookCard
}

/** Stands in for the grid of cards, which read the weekday setting the page provides. */
const GridStub = defineComponent({
  name: 'VirtualBookGrid',
  props: { books: { type: Array as PropType<BookCard[]>, required: true } },
  setup(props) {
    const weekdays = inject(ISSUE_WEEKDAY_LABELS_KEY, ref(false))
    return { weekdays, bookIds: computed(() => props.books.map((book) => book.id).join(',')) }
  },
  template: '<div data-testid="grid" :data-book-ids="bookIds" :data-weekdays="String(weekdays)" />',
})

async function mountView() {
  const wrapper = mount(SeriesDetailView, {
    global: {
      stubs: {
        VirtualBookGrid: GridStub,
        IssueMonthBar: true,
        BookCoverArtwork: true,
        AddToCollectionSheet: true,
        BookQuickView: true,
        DeleteBookDialog: true,
        MagazineIssueSuggestionPanel: true,
        OpenIssueDaysPanel: true,
        MagazineIssueGapPanel: true,
        SeriesCompletionBar: true,
        SeriesGapBanner: true,
        EntityNotFound: true,
      },
    },
  })
  await nextTick()
  return wrapper
}

describe('SeriesDetailView for a newspaper', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('bookorbit:series-detail:group-by-media', 'false')
    localStorage.setItem('bookorbit:series-detail:issue-gaps', 'true')
    mocks.seriesInfo = ref({
      id: 42,
      name: 'The Courier',
      bookCount: 147,
      readCount: 0,
      authors: [],
      possibleGaps: [],
      expectedBookCount: null,
      isMagazine: true,
      isNewspaper: true,
    })
    mocks.items = ref([issue(2, '2025-11-08'), issue(1, '2025-11-07')])
    mocks.loadBooks.mockReset()
    mocks.loadBooks.mockResolvedValue(undefined)
    mocks.fetchSeriesBooks.mockReset()
    mocks.fetchSeriesBooks.mockResolvedValue({ items: [], total: 0, page: 0, size: 5, seriesInfo: mocks.seriesInfo.value })
    mocks.api.mockReset()
    mocks.api.mockResolvedValue({ ok: false })
    mocks.canEdit = false
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('browses a long run by month: the bar shows the listed month, and the issues come without year headings', async () => {
    const wrapper = await mountView()
    mocks.monthPaging!.listed('42||', { issueMonths: run, issuePeriod: '2025-11' })
    await nextTick()

    const bar = wrapper.getComponent(IssueMonthBar)
    expect(bar.props()).toMatchObject({ issueMonths: run, period: '2025-11', busy: false })
    expect(wrapper.find('[data-testid="issue-year-section"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="issue-year-jump-bar"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="grid"]').attributes('data-book-ids')).toBe('2,1')
  })

  it('lists the month picked on the bar from its first page, keeping what is on screen meanwhile', async () => {
    const wrapper = await mountView()
    mocks.monthPaging!.listed('42||', { issueMonths: run, issuePeriod: '2025-11' })
    await nextTick()
    mocks.loadBooks.mockClear()

    wrapper.getComponent(IssueMonthBar).vm.$emit('select', '2025-10')

    expect(mocks.monthPaging!.chosenIn('42||')).toBe('2025-10')
    expect(mocks.loadBooks).toHaveBeenCalledExactlyOnceWith({ reset: true, keepPreviousData: true })
  })

  it('lists a short run whole under its years, with no month bar', async () => {
    const wrapper = await mountView()

    expect(wrapper.findComponent(IssueMonthBar).exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="issue-year-section"]')).toHaveLength(1)
  })

  it('offers possible gaps in its own words, and asks for them once they are switched on', async () => {
    const wrapper = await mountView()

    const toggle = wrapper.get('[data-testid="series-issue-gaps-toggle"]')
    expect(toggle.element.parentElement!.getAttribute('title')).toBe('Show issues this newspaper may be missing, worked out from the issues you have')
    expect(mocks.api.mock.calls.some(([url]) => url.includes('/series/42/issue-gaps'))).toBe(true)
    expect(wrapper.getComponent(MagazineIssueGapPanel).props('newspaper')).toBe(true)
  })

  it('asks for no gaps while they are switched off', async () => {
    localStorage.setItem('bookorbit:series-detail:issue-gaps', 'false')

    const wrapper = await mountView()

    expect(wrapper.find('[data-testid="series-issue-gaps-toggle"]').exists()).toBe(true)
    expect(mocks.api.mock.calls.some(([url]) => url.includes('issue-gaps'))).toBe(false)
  })

  it("has its cards name each day's weekday, which a magazine's page does not", async () => {
    const paper = await mountView()
    expect(paper.get('[data-testid="grid"]').attributes('data-weekdays')).toBe('true')

    mocks.seriesInfo.value = { ...mocks.seriesInfo.value!, isNewspaper: undefined }
    const magazine = await mountView()
    expect(magazine.get('[data-testid="grid"]').attributes('data-weekdays')).toBe('false')
    expect(magazine.get('[data-testid="series-issue-gaps-toggle"]').element.parentElement!.getAttribute('title')).toBe(
      'Show issues this magazine may be missing, worked out from the issues you have',
    )
    expect(magazine.getComponent(MagazineIssueGapPanel).props('newspaper')).toBe(false)
  })

  it("reads the header's latest issue again once dates from covers were accepted, for a magazine as well", async () => {
    mocks.canEdit = true
    for (const isNewspaper of [true, undefined]) {
      mocks.seriesInfo.value = { ...mocks.seriesInfo.value!, isNewspaper }
      const wrapper = await mountView()
      await flushPromises()
      const headerReads = mocks.fetchSeriesBooks.mock.calls.length
      mocks.loadBooks.mockClear()

      wrapper.getComponent(MagazineIssueSuggestionPanel).vm.$emit('changed')
      await flushPromises()

      expect(mocks.fetchSeriesBooks.mock.calls.length).toBe(headerReads + 1)
      expect(mocks.loadBooks).toHaveBeenCalledWith({ reset: true, keepPreviousData: true })
    }
  })

  it('leaves the description someone opened in the header open while it reads the latest issue again', async () => {
    mocks.canEdit = true
    const latest = { ...issue(2, '2025-11-08'), description: 'A long front page' }
    mocks.fetchSeriesBooks.mockResolvedValue({ items: [latest], total: 1, page: 0, size: 5, seriesInfo: mocks.seriesInfo.value })
    mocks.api.mockResolvedValue({ ok: true, json: () => Promise.resolve(latest) } as never)
    const wrapper = await mountView()
    await flushPromises()
    const description = () => wrapper.find('.description-content')
    expect(description().classes()).toContain('line-clamp-3')
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Show more')!
      .trigger('click')

    let answer!: (detail: unknown) => void
    mocks.api.mockResolvedValue({ ok: true, json: () => new Promise((resolve) => (answer = resolve)) } as never)
    wrapper.getComponent(MagazineIssueSuggestionPanel).vm.$emit('changed')
    await flushPromises()
    expect(description().exists()).toBe(true)
    expect(description().classes()).not.toContain('line-clamp-3')

    answer(latest)
    await flushPromises()
    expect(description().classes()).not.toContain('line-clamp-3')
  })

  it('says a newspaper has no issues where a magazine page would say magazine', async () => {
    mocks.items.value = []

    const wrapper = await mountView()

    expect(wrapper.text()).toContain('No issues found for this newspaper')
  })
})
