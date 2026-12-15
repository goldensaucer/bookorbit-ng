import { effectScope, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpenIssueDaysResponse } from '@bookorbit/types'
import { useOpenIssueDays } from '../useOpenIssueDays'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

const OPEN: OpenIssueDaysResponse = {
  count: 3,
  example: { bookId: 41, fileName: 'Post_251103.pdf', days: { 'year-first': '2025-11-03', 'year-last': '2003-11-25' } },
  continuing: false,
}
const SETTLED: OpenIssueDaysResponse = { count: 0, example: null, continuing: false }
const BEING_READ: OpenIssueDaysResponse = { ...OPEN, count: 900, continuing: true }

const answer = (value: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => value })

function setup(enabled = true) {
  const seriesId = ref<number | null>(12)
  const libraryId = ref<number | null>(6)
  const on = ref(enabled)
  const scope = effectScope()
  const result = scope.run(() => useOpenIssueDays({ seriesId, libraryId, enabled: on }))!
  return { ...result, seriesId, libraryId, on, scope }
}

describe('useOpenIssueDays', () => {
  beforeEach(() => {
    mocks.api.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks nothing while off, then asks for the title in the library its page lists', async () => {
    mocks.api.mockResolvedValue(answer(OPEN))
    const { open, on } = setup(false)

    await flushPromises()
    expect(mocks.api).not.toHaveBeenCalled()
    expect(open.value).toBeNull()

    on.value = true
    await flushPromises()

    expect(mocks.api).toHaveBeenCalledWith('/api/v1/magazine-issues/open-days?seriesId=12&libraryId=6')
    expect(open.value).toEqual(OPEN)
  })

  it('goes without the offer when the page cannot ask', async () => {
    mocks.api.mockResolvedValue(answer(null, false))
    const { open, failed } = setup()

    await flushPromises()

    expect(open.value).toBeNull()
    expect(failed.value).toBe(false)
  })

  it('dates the example by the order chosen, then asks again what is still open', async () => {
    mocks.api
      .mockResolvedValueOnce(answer(OPEN))
      .mockResolvedValueOnce(answer({ reread: 2, continuing: false }))
      .mockResolvedValueOnce(answer(SETTLED))
    const { open, pick, picking, continuing } = setup()
    await flushPromises()

    const saved = pick('year-first')
    expect(picking.value).toBe('year-first')

    await expect(saved).resolves.toBe(true)
    expect(mocks.api).toHaveBeenNthCalledWith(2, '/api/v1/books/41/magazine-issue/day-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order: 'year-first' }),
    })
    expect(open.value).toEqual(SETTLED)
    expect(picking.value).toBeNull()
    expect(continuing.value).toBe(false)
  })

  it('says while the title is still being read again, and asks what is open again until it is done', async () => {
    vi.useFakeTimers()
    mocks.api
      .mockResolvedValueOnce(answer(OPEN))
      .mockResolvedValueOnce(answer({ reread: 400, continuing: true }))
      .mockResolvedValueOnce(answer(BEING_READ))
      .mockResolvedValueOnce(answer(BEING_READ))
      .mockResolvedValueOnce(answer(SETTLED))
    const { open, pick, continuing } = setup()
    await flushPromises()

    await pick('year-last')
    expect(continuing.value).toBe(true)
    expect(mocks.api).toHaveBeenCalledTimes(3)

    await vi.advanceTimersByTimeAsync(3_000)
    expect(mocks.api).toHaveBeenCalledTimes(4)
    expect(continuing.value).toBe(true)

    await vi.advanceTimersByTimeAsync(3_000)
    expect(open.value).toEqual(SETTLED)
    expect(continuing.value).toBe(false)

    await vi.advanceTimersByTimeAsync(30_000)
    expect(mocks.api).toHaveBeenCalledTimes(5)
  })

  it('finds a title still being read again when its page opens, and stops asking once the page is left', async () => {
    vi.useFakeTimers()
    mocks.api.mockResolvedValue(answer(BEING_READ))
    const { continuing, scope } = setup()
    await flushPromises()
    expect(continuing.value).toBe(true)

    await vi.advanceTimersByTimeAsync(3_000)
    expect(mocks.api).toHaveBeenCalledTimes(2)

    scope.stop()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(mocks.api).toHaveBeenCalledTimes(2)
  })

  it('keeps the question when the choice cannot be saved, and takes one choice at a time', async () => {
    let refuse!: (value: ReturnType<typeof answer>) => void
    mocks.api.mockResolvedValueOnce(answer(OPEN)).mockImplementationOnce(() => new Promise((resolve) => (refuse = resolve)))
    const { open, pick, failed } = setup()
    await flushPromises()

    const first = pick('year-first')
    await expect(pick('year-last')).resolves.toBe(false)
    refuse(answer(null, false))

    await expect(first).resolves.toBe(false)
    expect(failed.value).toBe(true)
    expect(open.value).toEqual(OPEN)
    expect(mocks.api).toHaveBeenCalledTimes(2)
  })

  it('has nothing to choose while no file is open', async () => {
    mocks.api.mockResolvedValue(answer(SETTLED))
    const { pick } = setup()
    await flushPromises()

    await expect(pick('year-first')).resolves.toBe(false)
    expect(mocks.api).toHaveBeenCalledTimes(1)
  })

  it('drops an answer that a newer question overtook', async () => {
    let answerFirst!: (value: ReturnType<typeof answer>) => void
    mocks.api.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve))).mockResolvedValueOnce(answer(SETTLED))
    const { open, seriesId } = setup()

    seriesId.value = 13
    await flushPromises()
    answerFirst(answer(OPEN))
    await flushPromises()

    expect(open.value).toEqual(SETTLED)
  })
})
