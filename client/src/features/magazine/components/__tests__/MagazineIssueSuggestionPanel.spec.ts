import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookCard, MagazineIssueSuggestion, MagazineIssueSuggestionsResponse } from '@bookorbit/types'
import { setI18nLocale } from '@/i18n'
import MagazineIssueSuggestionPanel from '../MagazineIssueSuggestionPanel.vue'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>(),
  coverReadingOn: true,
  listing: null as unknown,
}))
// Whether cover reading is on and the readings waiting are answered here; saves, starts and dismissals go to `mocks.api`.
vi.mock('@/lib/api', () => ({
  api: (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const ok = (value: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => value })
    if (url === '/api/v1/magazine-issues/cover-reading') return ok({ enabled: mocks.coverReadingOn })
    if (url.startsWith('/api/v1/magazine-issues/suggestions?')) return ok(mocks.listing)
    return mocks.api(input, init)
  },
}))

const response = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value })

function suggestion(id: number, dated = true): MagazineIssueSuggestion {
  return {
    book: {
      id,
      title: `Nintendo Power - Vol. ${id}`,
      publishedYear: null,
      hasCover: true,
      coverVersion: 'v1',
      magazineIssue: {
        issueDate: null,
        precision: null,
        issueNumber: null,
        issueVolume: String(id),
        kind: 'regular',
        label: `Vol. ${id}`,
        source: 'path',
      },
    } as unknown as BookCard,
    reading: {
      printed: { date: dated ? 'NOV/DEC 2020' : null, number: null, volume: null, kind: null },
      issue: dated
        ? { issueDate: '2020-11-01', precision: 'month', issueNumber: null, issueVolume: null, kind: 'regular', label: 'November-December 2020' }
        : null,
    },
    readAt: '2026-12-08T09:00:00.000Z',
  }
}

function listing(overrides: Partial<MagazineIssueSuggestionsResponse> = {}): MagazineIssueSuggestionsResponse {
  return { suggestions: [], pending: 0, blank: 0, unread: 0, run: null, ...overrides }
}

async function mountPanel() {
  const wrapper = mount(MagazineIssueSuggestionPanel, {
    props: { seriesId: 9, libraryId: null, magazine: 'Nintendo Power' },
    global: {
      stubs: {
        ConfirmDialog: { name: 'ConfirmDialog', props: ['open', 'title', 'description'], emits: ['confirm', 'cancel'], template: '<div />' },
        MagazineIssueEditorDialog: {
          name: 'MagazineIssueEditorDialog',
          props: ['open', 'bookId', 'issue', 'reading'],
          emits: ['close', 'saved'],
          template: '<div />',
        },
      },
    },
  })
  await flushPromises()
  return wrapper
}

beforeEach(async () => {
  mocks.api.mockReset()
  mocks.coverReadingOn = true
  mocks.listing = listing()
  await setI18nLocale('en')
})

describe('MagazineIssueSuggestionPanel', () => {
  it('stays out of the way while there is nothing to read or review', async () => {
    const wrapper = await mountPanel()
    expect(wrapper.find('[data-testid="magazine-issue-suggestions"]').exists()).toBe(false)

    mocks.coverReadingOn = false
    mocks.listing = listing({ unread: 18 })
    const off = await mountPanel()
    expect(off.find('[data-testid="magazine-issue-suggestions"]').exists()).toBe(false)
  })

  it('offers to read the undated covers, and starts only once the cost is confirmed', async () => {
    mocks.listing = listing({ unread: 18 })
    mocks.api.mockResolvedValueOnce(
      response(
        { id: 'run-1', status: 'queued', total: 18, processed: 0, suggested: 0, nothing: 0, skipped: 0, failed: 0, errorCode: null, mine: true },
        202,
      ),
    )
    const wrapper = await mountPanel()

    expect(wrapper.get('[data-testid="issue-covers-summary"]').text()).toContain('18 issues have no date')
    await wrapper.get('[data-testid="issue-covers-start"]').trigger('click')
    const confirm = wrapper.findComponent({ name: 'ConfirmDialog' })
    expect(confirm.props()).toMatchObject({ open: true, title: 'Read 18 covers?' })
    expect(mocks.api).not.toHaveBeenCalled()

    mocks.listing = listing({
      unread: 18,
      run: { id: 'run-1', status: 'running', total: 18, processed: 4, suggested: 3, nothing: 1, skipped: 0, failed: 0, errorCode: null, mine: true },
    })
    confirm.vm.$emit('confirm')
    await flushPromises()

    expect(String(mocks.api.mock.calls[0]![0])).toBe('/api/v1/magazine-issues/cover-runs')
    expect(wrapper.get('[data-testid="issue-covers-summary"]').text()).toContain('Reading covers: 4 of 18')
    expect(wrapper.find('[data-testid="issue-covers-stop"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('lists each reading against the issue as it stands, with what its cover printed', async () => {
    mocks.listing = listing({ suggestions: [suggestion(268), suggestion(269, false)], pending: 2, blank: 1 })
    const wrapper = await mountPanel()

    expect(wrapper.text()).toContain('1 suggestion to review')
    const rows = wrapper.findAll('[data-testid="issue-covers-row"]')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.text()).toContain('Vol. 268')
    expect(rows[0]!.get('[data-testid="issue-covers-suggested"]').text()).toBe('November-December 2020 Vol. 268')
    expect(rows[0]!.text()).toContain('Cover reads "NOV/DEC 2020"')
    expect(rows[0]!.find('img').attributes('src')).toContain('/api/v1/books/268/thumbnail')
    expect(wrapper.get('[data-testid="issue-covers-blank"]').text()).toContain('1 cover showed no new date or number.')
  })

  it('counts a cover that only repeats the issue it names with the blank ones, not as one to accept', async () => {
    const repeated = suggestion(270, false)
    repeated.reading = {
      printed: { date: null, number: '270', volume: null, kind: null },
      issue: { issueDate: null, precision: null, issueNumber: '270', issueVolume: null, kind: 'regular', label: '#270' },
    }
    mocks.listing = listing({ suggestions: [suggestion(268), repeated, suggestion(269, false)], pending: 3, blank: 1 })
    const wrapper = await mountPanel()

    expect(wrapper.text()).toContain('1 suggestion to review')
    expect(wrapper.findAll('[data-testid="issue-covers-row"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="issue-covers-accept-all"]').text()).toContain('1')
    expect(wrapper.get('[data-testid="issue-covers-blank"]').text()).toContain('2 covers showed no new date or number.')
  })

  it('saves an accepted reading and tells the page its issues changed', async () => {
    mocks.listing = listing({ suggestions: [suggestion(268)], pending: 1 })
    mocks.api.mockResolvedValueOnce(response({ id: 268 }))
    const wrapper = await mountPanel()

    mocks.listing = listing()
    await wrapper.get('[data-testid="issue-covers-accept"]').trigger('click')
    await flushPromises()

    expect(String(mocks.api.mock.calls[0]![0])).toBe('/api/v1/books/268/magazine-issue')
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('opens the issue editor with the reading filled in', async () => {
    mocks.listing = listing({ suggestions: [suggestion(268)], pending: 1 })
    const wrapper = await mountPanel()

    await wrapper.get('[data-testid="issue-covers-edit"]').trigger('click')

    const editor = wrapper.findComponent({ name: 'MagazineIssueEditorDialog' })
    expect(editor.props()).toMatchObject({ open: true, bookId: 268, reading: suggestion(268).reading })
    editor.vm.$emit('saved')
    await flushPromises()
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('dismisses the covers that gave nothing in one go', async () => {
    mocks.listing = listing({ suggestions: [suggestion(268, false), suggestion(269, false)], pending: 2, blank: 2 })
    mocks.api.mockResolvedValueOnce(response({ dismissed: 2 }))
    const wrapper = await mountPanel()

    mocks.listing = listing({ unread: 2 })
    await wrapper.get('[data-testid="issue-covers-dismiss-blank"]').trigger('click')
    await flushPromises()

    expect(JSON.parse(String(mocks.api.mock.calls[0]![1]!.body))).toEqual({ bookIds: [268, 269] })
    expect(wrapper.emitted('changed')).toBeUndefined()
  })
})
