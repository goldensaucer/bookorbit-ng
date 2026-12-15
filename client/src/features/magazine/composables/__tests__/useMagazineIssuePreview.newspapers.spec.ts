import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMagazineIssuePreview } from '../useMagazineIssuePreview'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

function bodies() {
  return mocks.api.mock.calls.map(([, init]) => JSON.parse(init!.body as string) as unknown)
}

describe('useMagazineIssuePreview for a newspaper library', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.api.mockReset()
    mocks.api.mockResolvedValue({ ok: true, json: async () => ({ samples: [] }) })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('names the kind of library, so the server reads the names by newspaper defaults', async () => {
    const scope = effectScope()
    scope.run(() => useMagazineIssuePreview({ folders: () => ['/papers'], enabled: () => true, newspapers: () => true }))

    await vi.advanceTimersByTimeAsync(300)

    expect(bodies()).toEqual([{ paths: ['/papers'], contentType: 'newspapers' }])
    scope.stop()
  })

  it('names the library being edited, so its names read as its scans read them', async () => {
    const scope = effectScope()
    scope.run(() => useMagazineIssuePreview({ folders: () => ['/papers'], enabled: () => true, newspapers: () => true, libraryId: () => 6 }))

    await vi.advanceTimersByTimeAsync(300)

    expect(bodies()).toEqual([{ paths: ['/papers'], contentType: 'newspapers', libraryId: 6 }])
    scope.stop()
  })

  it('names no library while one is being made', async () => {
    const scope = effectScope()
    scope.run(() => useMagazineIssuePreview({ folders: () => ['/papers'], enabled: () => true, newspapers: () => true, libraryId: () => null }))

    await vi.advanceTimersByTimeAsync(300)

    expect(bodies()).toEqual([{ paths: ['/papers'], contentType: 'newspapers' }])
    scope.stop()
  })

  it('reads by the section words the editor has, again as they change, and sends none for magazines', async () => {
    const words = ref<string[]>([])
    const newspapers = ref(true)
    const scope = effectScope()
    scope.run(() =>
      useMagazineIssuePreview({
        folders: () => ['/papers'],
        enabled: () => true,
        newspapers: () => newspapers.value,
        sectionWords: () => words.value,
      }),
    )
    await vi.advanceTimersByTimeAsync(300)
    words.value = ['Heimat']
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    newspapers.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)

    expect(bodies()).toEqual([
      { paths: ['/papers'], contentType: 'newspapers', newspaperSectionWords: [] },
      { paths: ['/papers'], contentType: 'newspapers', newspaperSectionWords: ['Heimat'] },
      { paths: ['/papers'] },
    ])
    scope.stop()
  })

  it('reads the folders again when the kind of library changes', async () => {
    const newspapers = ref(false)
    const scope = effectScope()
    scope.run(() => useMagazineIssuePreview({ folders: () => ['/papers'], enabled: () => true, newspapers: () => newspapers.value }))
    await vi.advanceTimersByTimeAsync(300)

    newspapers.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)

    expect(bodies()).toEqual([{ paths: ['/papers'] }, { paths: ['/papers'], contentType: 'newspapers' }])
    scope.stop()
  })
})
