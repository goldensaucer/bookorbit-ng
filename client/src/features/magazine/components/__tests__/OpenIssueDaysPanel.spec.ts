import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpenIssueDaysResponse } from '@bookorbit/types'
import OpenIssueDaysPanel from '../OpenIssueDaysPanel.vue'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

const OPEN: OpenIssueDaysResponse = {
  count: 3,
  example: { bookId: 41, fileName: 'Post_251103.pdf', days: { 'year-first': '2025-11-03', 'year-last': '2003-11-25' } },
}
const SETTLED: OpenIssueDaysResponse = { count: 0, example: null }

const answer = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value })

async function mountPanel() {
  const wrapper = mount(OpenIssueDaysPanel, { props: { seriesId: 12, libraryId: 6 } })
  await flushPromises()
  return wrapper
}

describe('OpenIssueDaysPanel', () => {
  beforeEach(() => {
    mocks.api.mockReset()
  })

  it('stays away from a title with no name to settle', async () => {
    mocks.api.mockResolvedValue(answer(SETTLED))

    const wrapper = await mountPanel()

    expect(wrapper.find('[data-testid="open-issue-days"]').exists()).toBe(false)
  })

  it('shows one file read both ways, each as the day it would be', async () => {
    mocks.api.mockResolvedValue(answer(OPEN))

    const wrapper = await mountPanel()

    expect(wrapper.text()).toContain('3 file names read as two different days')
    expect(wrapper.get('[data-testid="open-issue-days-file"]').text()).toBe('Which day is Post_251103.pdf?')
    expect(wrapper.get('[data-testid="open-issue-days-year-first"]').text()).toBe('3 November 2025 year first')
    expect(wrapper.get('[data-testid="open-issue-days-year-last"]').text()).toBe('25 November 2003 year last')
  })

  it('saves the day chosen, tells the page its issues changed, and goes once nothing is open', async () => {
    mocks.api
      .mockResolvedValueOnce(answer(OPEN))
      .mockResolvedValueOnce(answer({ reread: 2, continuing: false }))
      .mockResolvedValueOnce(answer(SETTLED))
    const wrapper = await mountPanel()

    await wrapper.get('[data-testid="open-issue-days-year-last"]').trigger('click')
    await flushPromises()

    expect(mocks.api).toHaveBeenNthCalledWith(
      2,
      '/api/v1/books/41/magazine-issue/day-order',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ order: 'year-last' }) }),
    )
    expect(wrapper.emitted('changed')).toHaveLength(1)
    expect(wrapper.find('[data-testid="open-issue-days"]').exists()).toBe(false)
  })

  it('asks again what is open when issues were edited elsewhere on the page', async () => {
    mocks.api.mockResolvedValueOnce(answer(OPEN)).mockResolvedValueOnce(answer(SETTLED))
    const wrapper = await mountPanel()

    await wrapper.setProps({ refreshKey: 1 })
    await flushPromises()

    expect(mocks.api).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="open-issue-days"]').exists()).toBe(false)
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('says the rest is still being read when a long title outlasts the wait', async () => {
    mocks.api
      .mockResolvedValueOnce(answer(OPEN))
      .mockResolvedValueOnce(answer({ reread: 400, continuing: true }))
      .mockResolvedValueOnce(answer(SETTLED))
    const wrapper = await mountPanel()

    await wrapper.get('[data-testid="open-issue-days-year-first"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="open-issue-days-continuing"]').text()).toContain('being read again in the background')
  })

  it('keeps the question and says so when the choice cannot be saved', async () => {
    mocks.api.mockResolvedValueOnce(answer(OPEN)).mockResolvedValueOnce(answer(null, 403))
    const wrapper = await mountPanel()

    await wrapper.get('[data-testid="open-issue-days-year-first"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('The choice could not be saved. Try again.')
    expect(wrapper.emitted('changed')).toBeUndefined()
    expect(wrapper.find('[data-testid="open-issue-days-year-first"]').exists()).toBe(true)
  })
})
