import { effectScope, nextTick, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMagazineIssuePreview } from '../useMagazineIssuePreview'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

function setup(initialFolders: string[], magazines = true) {
  const folders = ref(initialFolders)
  const enabled = ref(magazines)
  const scope = effectScope()
  const preview = scope.run(() => useMagazineIssuePreview({ folders: () => folders.value, enabled: () => enabled.value }))!
  return { ...preview, folders, enabled, scope }
}

function answer(samples: unknown[]) {
  return { ok: true, json: async () => ({ samples }) }
}

describe('useMagazineIssuePreview', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.api.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads the folders once edits pause, and only the latest answer counts', async () => {
    let answerFirst!: (value: ReturnType<typeof answer>) => void
    mocks.api
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce(answer([{ relativePath: 'b.pdf' }]))
    const { samples, loading, folders } = setup(['/a'])

    expect(loading.value).toBe(true)
    await vi.advanceTimersByTimeAsync(300)
    folders.value = ['/a', '/b']
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    answerFirst(answer([{ relativePath: 'a.pdf' }]))
    await flushPromises()

    expect(mocks.api).toHaveBeenCalledTimes(2)
    expect(JSON.parse(mocks.api.mock.calls[1]![1]!.body as string)).toEqual({ paths: ['/a', '/b'] })
    expect(mocks.api.mock.calls[0]![1]!.signal!.aborted).toBe(true)
    expect(samples.value).toEqual([{ relativePath: 'b.pdf' }])
    expect(loading.value).toBe(false)
  })

  it('waits for a burst of edits to end before reading', async () => {
    mocks.api.mockResolvedValue(answer([]))
    const { folders } = setup(['/a'])

    folders.value = ['/a', '/b']
    await nextTick()
    await vi.advanceTimersByTimeAsync(299)
    expect(mocks.api).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.api).toHaveBeenCalledTimes(1)
  })

  it('reads nothing for a books library or no folders, and clears what it had', async () => {
    mocks.api.mockResolvedValue(answer([{ relativePath: 'a.pdf' }]))
    const { samples, enabled, folders } = setup(['/a'])
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    expect(samples.value).toHaveLength(1)

    enabled.value = false
    await nextTick()
    expect(samples.value).toEqual([])

    enabled.value = true
    folders.value = []
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    expect(mocks.api).toHaveBeenCalledTimes(1)
  })

  it('says it failed when the server will not read the folders', async () => {
    mocks.api.mockResolvedValue({ ok: false, json: async () => ({}) })
    const { failed, loading, refresh } = setup(['/a'])
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()

    expect(failed.value).toBe(true)
    expect(loading.value).toBe(false)

    mocks.api.mockResolvedValue(answer([]))
    refresh()
    await flushPromises()
    expect(failed.value).toBe(false)
  })
})
