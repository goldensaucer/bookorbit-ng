import { nextTick, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn<(path: string) => Promise<unknown>>())
const push = vi.hoisted(() => vi.fn<(to: unknown) => Promise<void>>().mockResolvedValue(undefined))
vi.mock('@/lib/api', () => ({ api }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

const { useNextIssue } = await import('../useNextIssue')

const NEXT = { bookId: 150, fileId: 1500, format: 'cbz', title: 'Wired - April 2024', seriesIndex: '2024.0400', issueLabel: 'April 2024' }
const NEXT_REQUEST = '/api/v1/series/191/books/149/next?includeDjvu=true'

function answer({ next = NEXT as unknown, ok = true } = {}) {
  api.mockImplementation(async () => ({ ok, json: async () => ({ next }) }))
}

describe('useNextIssue', () => {
  const beforeOpen = vi.fn<() => Promise<void>>()

  beforeEach(() => {
    api.mockReset()
    push.mockClear()
    beforeOpen.mockReset().mockResolvedValue(undefined)
    answer()
  })

  function setup({ seriesId = 191 as number | null, enabled = true } = {}) {
    const state = { seriesId: ref(seriesId), enabled: ref(enabled) }
    return { ...state, ...useNextIssue(149, { ...state, beforeOpen }) }
  }

  it('asks once, a page before the end, in any format, and offers the next issue only on the last page', async () => {
    const { nextIssue, followPage } = setup()

    followPage(80, 100)
    expect(api).not.toHaveBeenCalled()

    followPage(99, 100)
    await flushPromises()
    expect(nextIssue.value).toBeNull()

    followPage(100, 100)
    await flushPromises()
    expect(nextIssue.value).toEqual(NEXT)
    expect(api.mock.calls).toEqual([[NEXT_REQUEST]])

    followPage(40, 100)
    expect(nextIssue.value).toBeNull()
  })

  it('offers the next issue of a one-page issue as it opens', async () => {
    const { nextIssue, followPage } = setup()

    followPage(1, 1)
    await flushPromises()

    expect(nextIssue.value).toEqual(NEXT)
  })

  it('asks nothing for a PDF that is no issue, nor in a peek', async () => {
    const book = setup({ seriesId: null })
    book.followPage(10, 10)
    await flushPromises()

    const peek = setup({ enabled: false })
    peek.followPage(10, 10)
    await flushPromises()

    expect(api).not.toHaveBeenCalled()
    expect(book.nextIssue.value).toBeNull()
    expect(peek.nextIssue.value).toBeNull()
  })

  it('offers nothing at the end of the run or when the server fails', async () => {
    answer({ next: null })
    const last = setup()
    last.followPage(10, 10)
    await flushPromises()
    expect(last.nextIssue.value).toBeNull()

    answer({ ok: false })
    const refused = setup()
    refused.followPage(10, 10)
    await flushPromises()
    expect(refused.nextIssue.value).toBeNull()

    api.mockRejectedValue(new Error('offline'))
    const offline = setup()
    offline.followPage(10, 10)
    await flushPromises()
    expect(offline.nextIssue.value).toBeNull()
  })

  it('asks on the last page once a peek turns into reading, or once the title is known', async () => {
    const peek = setup({ enabled: false })
    peek.followPage(10, 10)
    peek.enabled.value = true
    await nextTick()
    await flushPromises()
    expect(peek.nextIssue.value).toEqual(NEXT)

    const late = setup({ seriesId: null })
    late.followPage(10, 10)
    late.seriesId.value = 191
    await nextTick()
    await flushPromises()
    expect(late.nextIssue.value).toEqual(NEXT)

    expect(api.mock.calls).toEqual([[NEXT_REQUEST], [NEXT_REQUEST]])
  })

  it('stays away once put away', async () => {
    const { nextIssue, followPage, dismissNextIssue } = setup()
    followPage(10, 10)
    await flushPromises()
    dismissNextIssue()
    followPage(9, 10)
    followPage(10, 10)

    expect(nextIssue.value).toBeNull()
  })

  it('saves the place first, then opens the issue in its own format, once', async () => {
    const { followPage, openNextIssue } = setup()
    followPage(10, 10)
    await flushPromises()
    let saved = () => {}
    beforeOpen.mockImplementation(() => new Promise((resolve) => (saved = resolve)))

    const first = openNextIssue()
    await openNextIssue()
    expect(push).not.toHaveBeenCalled()
    saved()
    await first

    expect(push).toHaveBeenCalledExactlyOnceWith({ name: 'reader', params: { bookId: 150, fileId: 1500 }, query: { format: 'cbz' } })
  })
})
