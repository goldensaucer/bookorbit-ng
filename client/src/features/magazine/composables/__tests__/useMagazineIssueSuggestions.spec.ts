import { effectScope, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookCard, MagazineCoverRun, MagazineIssueSuggestion, MagazineIssueSuggestionsResponse } from '@bookorbit/types'
import { COVER_RUN_POLL_MS, useMagazineIssueSuggestions } from '../useMagazineIssueSuggestions'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>(),
  cancelBulkRun: vi.fn<(runId: string) => Promise<void>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))
vi.mock('@/features/jobs/lib/bulk-runs', () => ({ cancelBulkRun: mocks.cancelBulkRun }))

const response = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value })

function suggestion(id: number, dated = true): MagazineIssueSuggestion {
  return {
    book: { id, title: `Vol. ${id}`, publishedYear: null, magazineIssue: null } as unknown as BookCard,
    reading: {
      printed: { date: dated ? 'MARCH 1991' : null, number: null, volume: null, kind: null },
      issue: dated
        ? { issueDate: '1991-03-01', precision: 'month', issueNumber: null, issueVolume: null, kind: 'regular', label: 'March 1991' }
        : null,
    },
    readAt: '2026-12-08T09:00:00.000Z',
  }
}

function listing(overrides: Partial<MagazineIssueSuggestionsResponse> = {}): MagazineIssueSuggestionsResponse {
  return { suggestions: [], pending: 0, blank: 0, unread: 0, run: null, ...overrides }
}

function coverRun(overrides: Partial<MagazineCoverRun> = {}): MagazineCoverRun {
  return {
    id: 'run-1',
    status: 'running',
    total: 3,
    processed: 1,
    suggested: 1,
    nothing: 0,
    skipped: 0,
    failed: 0,
    errorCode: null,
    mine: true,
    ...overrides,
  }
}

function setup(libraryId: number | null = null) {
  const scope = effectScope()
  const options = { seriesId: ref<number | null>(9), libraryId: ref<number | null>(libraryId), enabled: ref(true) }
  return { ...scope.run(() => useMagazineIssueSuggestions(options))!, scope, options }
}

function urls(): string[] {
  return mocks.api.mock.calls.map(([input]) => String(input))
}

describe('useMagazineIssueSuggestions', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.api.mockReset()
    mocks.cancelBulkRun.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("loads the magazine's readings for the library its page is narrowed to", async () => {
    mocks.api.mockResolvedValueOnce(response(listing({ suggestions: [suggestion(28)], pending: 1, unread: 4 })))
    const { data, state } = setup(2)
    await flushPromises()

    expect(urls()).toEqual(['/api/v1/magazine-issues/suggestions?seriesId=9&libraryId=2'])
    expect(state.value).toBe('loaded')
    expect(data.value).toMatchObject({ pending: 1, unread: 4 })
  })

  it('asks again while a run goes, and says how it ended once it is gone', async () => {
    mocks.api
      .mockResolvedValueOnce(response(listing({ unread: 3, run: coverRun() })))
      .mockResolvedValueOnce(response(listing({ suggestions: [suggestion(28)], pending: 1 })))
      .mockResolvedValueOnce(response(coverRun({ status: 'completed', processed: 3, suggested: 2, failed: 1 })))
    const { endedRun, data, scope } = setup()
    await flushPromises()
    expect(data.value?.run?.id).toBe('run-1')

    await vi.advanceTimersByTimeAsync(COVER_RUN_POLL_MS)
    await flushPromises()

    expect(urls()[2]).toBe('/api/v1/magazine-issues/cover-runs/run-1')
    expect(endedRun.value).toMatchObject({ status: 'completed', suggested: 2, failed: 1 })
    expect(data.value?.run).toBeNull()

    await vi.advanceTimersByTimeAsync(COVER_RUN_POLL_MS * 2)
    expect(mocks.api).toHaveBeenCalledTimes(3)
    scope.stop()
  })

  it('starts a run for the page and follows it', async () => {
    mocks.api
      .mockResolvedValueOnce(response(listing({ unread: 3 })))
      .mockResolvedValueOnce(response(coverRun({ status: 'queued', processed: 0 }), 202))
      .mockResolvedValueOnce(response(listing({ unread: 3, run: coverRun({ status: 'queued', processed: 0 }) })))
    const { start, data, scope } = setup(2)
    await flushPromises()

    await start()

    const [url, init] = mocks.api.mock.calls[1]!
    expect(String(url)).toBe('/api/v1/magazine-issues/cover-runs')
    expect(init).toMatchObject({ method: 'POST' })
    expect(JSON.parse(String(init!.body))).toEqual({ seriesId: 9, libraryId: 2 })
    expect(data.value?.run?.status).toBe('queued')
    scope.stop()
  })

  it.each([
    [403, 'off'],
    [409, 'busy'],
    [400, 'none'],
    [429, 'tooMany'],
    [500, 'failed'],
  ] as const)('says why a run did not start when the server answers %i', async (status, failure) => {
    mocks.api.mockResolvedValueOnce(response(listing({ unread: 3 }))).mockResolvedValueOnce(response({}, status))
    mocks.api.mockResolvedValue(response(listing({ unread: 3 })))
    const { start, startFailure } = setup()
    await flushPromises()

    await start()

    expect(startFailure.value).toBe(failure)
  })

  it('stops a run through Jobs, as its other bulk actions do', async () => {
    mocks.api.mockResolvedValue(response(listing({ run: coverRun() })))
    mocks.cancelBulkRun.mockResolvedValue()
    const { stop, stopping, scope } = setup()
    await flushPromises()

    await stop()

    expect(mocks.cancelBulkRun).toHaveBeenCalledWith('run-1')
    expect(stopping.value).toBe(true)
    scope.stop()
  })

  it('accepts a reading by saving the issue the way its editor would', async () => {
    mocks.api
      .mockResolvedValueOnce(response(listing({ suggestions: [suggestion(28), suggestion(29)], pending: 2 })))
      .mockResolvedValueOnce(response({ id: 28 }))
      .mockResolvedValueOnce(response(listing({ suggestions: [suggestion(29)], pending: 1 })))
    const { accept, data, actionFailed } = setup()
    await flushPromises()

    await expect(accept(data.value!.suggestions[0]!)).resolves.toBe(true)

    const [url, init] = mocks.api.mock.calls[1]!
    expect(String(url)).toBe('/api/v1/books/28/magazine-issue')
    expect(init).toMatchObject({ method: 'PUT' })
    expect(JSON.parse(String(init!.body))).toEqual({
      issueDate: '1991-03-01',
      precision: 'month',
      issueNumber: null,
      issueVolume: null,
      kind: 'regular',
      label: null,
      issueEndDate: null,
      issueNumberEnd: null,
    })
    expect(data.value?.suggestions.map((item) => item.book.id)).toEqual([29])
    expect(actionFailed.value).toBe(false)
  })

  it('accepts every reading shown that gave a date, one at a time, and says when one did not save', async () => {
    mocks.api
      .mockResolvedValueOnce(response(listing({ suggestions: [suggestion(28), suggestion(29, false), suggestion(30)], pending: 3 })))
      .mockResolvedValueOnce(response({ id: 28 }))
      .mockResolvedValueOnce(response({}, 500))
      .mockResolvedValueOnce(response(listing({ suggestions: [suggestion(29, false), suggestion(30)], pending: 2 })))
    const { acceptAll, acceptingAll, actionFailed } = setup()
    await flushPromises()

    await expect(acceptAll()).resolves.toBe(1)

    expect(urls().slice(1, 3)).toEqual(['/api/v1/books/28/magazine-issue', '/api/v1/books/30/magazine-issue'])
    expect(acceptingAll.value).toBeNull()
    expect(actionFailed.value).toBe(true)
  })

  it('dismisses readings without touching their issues', async () => {
    mocks.api
      .mockResolvedValueOnce(response(listing({ suggestions: [suggestion(28, false), suggestion(29, false)], pending: 2 })))
      .mockResolvedValueOnce(response({ dismissed: 2 }))
      .mockResolvedValueOnce(response(listing({ unread: 2 })))
    const { dismiss, data } = setup()
    await flushPromises()

    await dismiss([28, 29])

    const [url, init] = mocks.api.mock.calls[1]!
    expect(String(url)).toBe('/api/v1/magazine-issues/suggestions/dismiss')
    expect(JSON.parse(String(init!.body))).toEqual({ bookIds: [28, 29] })
    expect(data.value).toMatchObject({ suggestions: [], pending: 0, unread: 2 })
  })

  it('asks nothing while it is not wanted', async () => {
    const scope = effectScope()
    scope.run(() => useMagazineIssueSuggestions({ seriesId: ref(9), libraryId: ref(null), enabled: ref(false) }))
    await flushPromises()

    expect(mocks.api).not.toHaveBeenCalled()
    scope.stop()
  })
})
