import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { DiscoveryOverview, DiscoveryRunStatus, DiscoverySuggestion } from '@bookorbit/types'

const api = vi.hoisted(() => ({
  fetchDiscoveryOverview: vi.fn<() => Promise<DiscoveryOverview>>(),
  fetchDiscoveryStatus: vi.fn<() => Promise<DiscoveryRunStatus>>(),
  startDiscoveryRefresh: vi.fn<() => Promise<DiscoveryRunStatus>>(),
  dismissDiscoverySuggestion: vi.fn<(payload: { workId: string; title: string }) => Promise<void>>(),
  restoreDiscoverySuggestion: vi.fn<(workId: string) => Promise<void>>(),
  restoreAllDiscoverySuggestions: vi.fn<() => Promise<void>>(),
}))
vi.mock('../api/discover.api', () => api)

const { useDiscover } = await import('../composables/useDiscover')

const IDLE: DiscoveryRunStatus = { running: false, phase: null, done: 0, total: 0 }

function suggestion(workId: string, title: string): DiscoverySuggestion {
  return {
    workId,
    goodreadsBookId: `book-${workId}`,
    title,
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
  }
}

function overview(patch: Partial<DiscoveryOverview> = {}): DiscoveryOverview {
  return {
    suggestions: [suggestion('1', 'First'), suggestion('2', 'Second')],
    seeds: { total: 3, used: 3, pending: 0, unmatched: 0 },
    lastRefreshedAt: '2026-12-01T10:00:00.000Z',
    lastOutcome: 'ok',
    run: IDLE,
    goodreadsEnabled: true,
    hardcover: 'not_connected',
    dismissedCount: 0,
    ...patch,
  }
}

function setup() {
  const scope = effectScope()
  const discover = scope.run(() => useDiscover())!
  return { discover, stop: () => scope.stop() }
}

describe('useDiscover', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    for (const mock of Object.values(api)) mock.mockReset()
    api.dismissDiscoverySuggestion.mockResolvedValue(undefined)
    api.restoreDiscoverySuggestion.mockResolvedValue(undefined)
    api.restoreAllDiscoverySuggestions.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('loads the suggestions without starting a refresh for a reader who has had one', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview())
    const { discover, stop } = setup()

    await discover.open()

    expect(discover.overview.value?.suggestions).toHaveLength(2)
    expect(discover.failed.value).toBe(false)
    expect(api.startDiscoveryRefresh).not.toHaveBeenCalled()
    stop()
  })

  it('starts the first refresh on its own when finished books have never been looked up', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(
      overview({ suggestions: [], lastRefreshedAt: null, lastOutcome: null, seeds: { total: 4, used: 0, pending: 4, unmatched: 0 } }),
    )
    api.startDiscoveryRefresh.mockResolvedValue({ running: true, phase: 'shelves', done: 0, total: 0 })
    const { discover, stop } = setup()

    await discover.open()

    expect(api.startDiscoveryRefresh).toHaveBeenCalledTimes(1)
    expect(discover.run.value.running).toBe(true)
    stop()
  })

  it.each([
    ['there are no finished books', { seeds: { total: 0, used: 0, pending: 0, unmatched: 0 } }],
    ['Goodreads is turned off', { goodreadsEnabled: false }],
  ])('does not start a first refresh when %s', async (_why, patch) => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview({ suggestions: [], lastRefreshedAt: null, lastOutcome: null, ...patch }))
    const { discover, stop } = setup()

    await discover.open()

    expect(api.startDiscoveryRefresh).not.toHaveBeenCalled()
    stop()
  })

  it('follows a running refresh and reloads the suggestions when it ends', async () => {
    api.fetchDiscoveryOverview.mockResolvedValueOnce(overview({ suggestions: [] }))
    api.startDiscoveryRefresh.mockResolvedValue({ running: true, phase: 'lookups', done: 0, total: 2 })
    api.fetchDiscoveryStatus.mockResolvedValueOnce({ running: true, phase: 'lookups', done: 1, total: 2 }).mockResolvedValueOnce(IDLE)
    const { discover, stop } = setup()
    await discover.open()

    expect(await discover.refresh()).toBe(true)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(discover.run.value).toEqual({ running: true, phase: 'lookups', done: 1, total: 2 })

    api.fetchDiscoveryOverview.mockResolvedValueOnce(overview())
    await vi.advanceTimersByTimeAsync(2_000)

    expect(discover.run.value.running).toBe(false)
    expect(discover.overview.value?.suggestions).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(api.fetchDiscoveryStatus).toHaveBeenCalledTimes(2)
    stop()
  })

  it('fills the page in while reader lists are still being read', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview({ suggestions: [] }))
    api.startDiscoveryRefresh.mockResolvedValue({ running: true, phase: 'lists', done: 0, total: 30 })
    api.fetchDiscoveryStatus.mockResolvedValue({ running: true, phase: 'lists', done: 3, total: 30 })
    const { discover, stop } = setup()
    await discover.open()
    await discover.refresh()
    expect(api.fetchDiscoveryOverview).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(8_000)

    expect(api.fetchDiscoveryStatus).toHaveBeenCalledTimes(4)
    expect(api.fetchDiscoveryOverview).toHaveBeenCalledTimes(2)
    stop()
  })

  it('keeps following a refresh after one status answer is lost', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview())
    api.startDiscoveryRefresh.mockResolvedValue({ running: true, phase: 'lookups', done: 0, total: 2 })
    api.fetchDiscoveryStatus.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(IDLE)
    const { discover, stop } = setup()
    await discover.open()
    await discover.refresh()

    await vi.advanceTimersByTimeAsync(4_000)

    expect(discover.run.value.running).toBe(false)
    stop()
  })

  it('reports a refresh the server would not start', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview())
    api.startDiscoveryRefresh.mockRejectedValue(new Error('409'))
    const { discover, stop } = setup()
    await discover.open()

    expect(await discover.refresh()).toBe(false)
    expect(discover.run.value.running).toBe(false)
    stop()
  })

  it('stops asking once the page is left', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview())
    api.startDiscoveryRefresh.mockResolvedValue({ running: true, phase: 'lookups', done: 0, total: 2 })
    const { discover, stop } = setup()
    await discover.open()
    await discover.refresh()

    stop()
    await vi.advanceTimersByTimeAsync(10_000)

    expect(api.fetchDiscoveryStatus).not.toHaveBeenCalled()
  })

  it('takes a dismissed suggestion off the page at once', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview())
    const { discover, stop } = setup()
    await discover.open()
    const first = discover.overview.value!.suggestions[0]!

    expect(await discover.dismiss(first)).toBe(true)

    expect(api.dismissDiscoverySuggestion).toHaveBeenCalledWith({ workId: '1', title: 'First' })
    expect(discover.overview.value?.suggestions.map((entry) => entry.workId)).toEqual(['2'])
    expect(discover.overview.value?.dismissedCount).toBe(1)
    stop()
  })

  it('puts a suggestion back when dismissing it fails', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview())
    api.dismissDiscoverySuggestion.mockRejectedValue(new Error('500'))
    const { discover, stop } = setup()
    await discover.open()

    expect(await discover.dismiss(discover.overview.value!.suggestions[0]!)).toBe(false)

    expect(discover.overview.value?.suggestions).toHaveLength(2)
    expect(discover.overview.value?.dismissedCount).toBe(0)
    stop()
  })

  it('reloads after bringing suggestions back', async () => {
    api.fetchDiscoveryOverview.mockResolvedValue(overview({ dismissedCount: 2 }))
    const { discover, stop } = setup()
    await discover.open()

    expect(await discover.restore('9')).toBe(true)
    expect(await discover.restoreAll()).toBe(true)

    expect(api.restoreDiscoverySuggestion).toHaveBeenCalledWith('9')
    expect(api.restoreAllDiscoverySuggestions).toHaveBeenCalledTimes(1)
    expect(api.fetchDiscoveryOverview).toHaveBeenCalledTimes(3)
    stop()
  })

  it('says so when the first load fails, and keeps what it had when a later one does', async () => {
    api.fetchDiscoveryOverview.mockRejectedValueOnce(new Error('offline'))
    const { discover, stop } = setup()

    await discover.open()
    expect(discover.failed.value).toBe(true)

    api.fetchDiscoveryOverview.mockResolvedValueOnce(overview())
    await discover.load()
    expect(discover.failed.value).toBe(false)

    api.fetchDiscoveryOverview.mockRejectedValueOnce(new Error('offline'))
    await discover.load()
    expect(discover.failed.value).toBe(false)
    expect(discover.overview.value?.suggestions).toHaveLength(2)
    stop()
  })
})
