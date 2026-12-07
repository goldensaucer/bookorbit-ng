import { effectScope, nextTick, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MagazineIssueGaps } from '@bookorbit/types'
import { useMagazineIssueGaps } from '../useMagazineIssueGaps'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

const APRIL: MagazineIssueGaps = { count: 1, gaps: [{ year: 1997, count: 1, firstLabel: 'April 1997', lastLabel: 'April 1997' }] }

function answer(issueGaps: MagazineIssueGaps | null) {
  return { ok: true, json: async () => ({ issueGaps }) }
}

function setup(enabled = true) {
  const seriesId = ref<number | null>(8)
  const libraryId = ref<number | null>(null)
  const on = ref(enabled)
  const scope = effectScope()
  const result = scope.run(() => useMagazineIssueGaps({ seriesId, libraryId, enabled: on }))!
  return { ...result, seriesId, libraryId, on, scope }
}

describe('useMagazineIssueGaps', () => {
  beforeEach(() => {
    mocks.api.mockReset()
  })

  it('asks nothing while the switch is off, then loads the series gaps for the chosen library', async () => {
    mocks.api.mockResolvedValue(answer(APRIL))
    const { gaps, state, on, libraryId } = setup(false)

    await flushPromises()
    expect(mocks.api).not.toHaveBeenCalled()
    expect(state.value).toBe('idle')

    libraryId.value = 3
    on.value = true
    await nextTick()
    expect(state.value).toBe('loading')
    await flushPromises()

    expect(mocks.api).toHaveBeenCalledWith('/api/v1/series/8/issue-gaps?libraryId=3')
    expect(state.value).toBe('loaded')
    expect(gaps.value).toEqual(APRIL)
  })

  it('drops an answer that a newer question overtook', async () => {
    let answerFirst!: (value: ReturnType<typeof answer>) => void
    mocks.api.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve))).mockResolvedValueOnce(answer(null))
    const { gaps, state, seriesId } = setup()

    seriesId.value = 9
    await flushPromises()
    answerFirst(answer(APRIL))
    await flushPromises()

    expect(mocks.api).toHaveBeenLastCalledWith('/api/v1/series/9/issue-gaps')
    expect(state.value).toBe('loaded')
    expect(gaps.value).toBeNull()
  })

  it('says when the gaps could not be loaded, and clears them when switched off', async () => {
    mocks.api.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) }).mockResolvedValueOnce(answer(APRIL))
    const { gaps, state, on, reload } = setup()

    await flushPromises()
    expect(state.value).toBe('failed')

    await reload()
    expect(gaps.value).toEqual(APRIL)

    on.value = false
    await flushPromises()
    expect(state.value).toBe('idle')
    expect(gaps.value).toBeNull()
  })
})
