import { effectScope, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegexMetadataReapplyJob } from '@bookorbit/types'
import { setI18nLocale } from '@/i18n'
import { useMagazineIssueReread } from '../useMagazineIssueReread'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>>(),
  toast: {
    loading: vi.fn<(message: string, options?: object) => string>(() => 'reread'),
    success: vi.fn<(message: string, options?: object) => void>(),
    error: vi.fn<(message: string, options?: object) => void>(),
    dismiss: vi.fn<(id?: string | number) => void>(),
  },
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))
vi.mock('vue-sonner', () => ({ toast: mocks.toast }))

const running: RegexMetadataReapplyJob = {
  id: 'job',
  libraryId: 1,
  status: 'running',
  total: 118,
  processed: 40,
  updated: 30,
  unchanged: 10,
  skipped: 0,
  failed: 0,
  failureSamples: [],
}
const response = (value: unknown, ok = true) => ({ ok, json: async () => value })
let scope: ReturnType<typeof effectScope>

beforeEach(async () => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.api.mockReset()
  scope = effectScope()
  await setI18nLocale('en')
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
})

function setup(libraryId: number | null = 1) {
  const onFinished = vi.fn<() => void>()
  const state = scope.run(() => useMagazineIssueReread(ref(libraryId), onFinished))!
  return { ...state, onFinished }
}

describe('useMagazineIssueReread', () => {
  it('re-reads the library in one toast that counts up, then says what changed and refreshes the page', async () => {
    mocks.api
      .mockResolvedValueOnce(response(null))
      .mockResolvedValueOnce(response({ ...running, processed: 0, updated: 0, unchanged: 0 }))
      .mockResolvedValueOnce(response(running))
      .mockResolvedValueOnce(response({ ...running, status: 'completed', processed: 118, updated: 92, unchanged: 25, failed: 1 }))
    const state = setup()
    await flushPromises()
    expect(state.label.value).toBe('Re-read issue details')

    await state.start()
    await flushPromises()
    expect(mocks.api.mock.calls[1]).toEqual(['/api/v1/scanner/libraries/1/reapply-regex-metadata', expect.objectContaining({ method: 'POST' })])
    expect(mocks.toast.loading).toHaveBeenCalledWith('Re-reading issue details')
    expect(state.running.value).toBe(true)

    await vi.advanceTimersByTimeAsync(1000)
    expect(state.label.value).toBe('Re-reading issues: 40 of 118')
    expect(mocks.toast.loading).toHaveBeenLastCalledWith('Re-reading issue details', { id: 'reread', description: '40 of 118 issues' })

    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.toast.success).toHaveBeenCalledWith('Issue details re-read: 92 issues updated', {
      id: 'reread',
      description: '1 issue file could not be read.',
    })
    expect(state.onFinished).toHaveBeenCalledTimes(1)
    expect(state.running.value).toBe(false)
  })

  it('shows a run already under way in the menu without raising a toast', async () => {
    mocks.api.mockResolvedValueOnce(response(running)).mockResolvedValueOnce(response({ ...running, status: 'completed', processed: 118 }))
    const state = setup()
    await flushPromises()
    expect(state.label.value).toBe('Re-reading issues: 40 of 118')

    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.toast.loading).not.toHaveBeenCalled()
    expect(mocks.toast.success).not.toHaveBeenCalled()
    expect(state.onFinished).not.toHaveBeenCalled()
  })

  it('turns the toast into the reason a run could not start', async () => {
    mocks.api
      .mockResolvedValueOnce(response(null))
      .mockResolvedValueOnce(response({ errorCode: 'REGEX_REAPPLY_ALREADY_RUNNING', message: 'server detail' }, false))
    const state = setup()
    await flushPromises()

    await state.start()
    expect(mocks.toast.error).toHaveBeenCalledWith('Issue details are already being re-read for this library.', { id: 'reread' })
    expect(state.running.value).toBe(false)
  })

  it('says so when the server loses the run', async () => {
    mocks.api.mockResolvedValueOnce(response(null)).mockResolvedValueOnce(response(running)).mockResolvedValueOnce(response(null))
    const state = setup()
    await flushPromises()
    await state.start()
    await flushPromises()

    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.toast.error).toHaveBeenCalledWith('Re-reading issue details stopped before it finished.', { id: 'reread' })
    expect(state.onFinished).not.toHaveBeenCalled()
  })

  it('asks nothing of the server for a library it cannot re-read', async () => {
    const state = setup(null)
    await flushPromises()
    await state.start()
    expect(mocks.api).not.toHaveBeenCalled()
    expect(mocks.toast.loading).not.toHaveBeenCalled()
  })

  it('clears its toast when the page closes mid-run', async () => {
    mocks.api.mockResolvedValueOnce(response(null)).mockResolvedValueOnce(response(running))
    const state = setup()
    await flushPromises()
    await state.start()

    scope.stop()
    expect(mocks.toast.dismiss).toHaveBeenCalledWith('reread')
  })
})
