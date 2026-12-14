import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MagazineIssue, MagazineIssueCoverReading } from '@bookorbit/types'
import { setI18nLocale } from '@/i18n'
import MagazineIssueEditorDialog from '../MagazineIssueEditorDialog.vue'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>(),
  coverReadingOn: false,
}))
// The dialog asks whether cover reading is on each time it opens; every other request goes to `mocks.api`.
vi.mock('@/lib/api', () => ({
  api: (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === '/api/v1/magazine-issues/cover-reading'
      ? Promise.resolve({ ok: true, status: 200, json: async () => ({ enabled: mocks.coverReadingOn }) })
      : mocks.api(input, init),
}))

const march: MagazineIssue = {
  issueDate: '2024-03-01',
  precision: 'month',
  issueNumber: null,
  issueVolume: null,
  kind: 'regular',
  label: 'March 2024',
  source: 'path',
}
const response = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value })

function mountDialog(issue: MagazineIssue | null = march) {
  return mount(MagazineIssueEditorDialog, {
    props: { open: true, bookId: 7, magazine: 'Wired', issue, fallbackYear: 2024 },
    attachTo: document.body,
  })
}

function field<T extends HTMLElement = HTMLInputElement>(testId: string): T {
  return document.body.querySelector<T>(`[data-testid="${testId}"]`)!
}

async function setValue(testId: string, value: string) {
  const element = field<HTMLInputElement | HTMLSelectElement>(testId)
  element.value = value
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input'))
  await flushPromises()
}

async function submit() {
  document.body.querySelector('[role="dialog"] form')!.dispatchEvent(new Event('submit'))
  await flushPromises()
}

beforeEach(async () => {
  mocks.api.mockReset()
  mocks.coverReadingOn = false
  await setI18nLocale('en')
})
afterEach(() => {
  document.body.innerHTML = ''
})

describe('MagazineIssueEditorDialog', () => {
  it('opens on the issue, shows what it will be called, and saves the edit', async () => {
    mocks.api.mockResolvedValueOnce(response({ id: 7, title: 'Wired - June 2024 #142' }))
    const wrapper = mountDialog()
    await flushPromises()
    expect(field<HTMLSelectElement>('issue-editor-precision').value).toBe('month')
    expect(field('issue-editor-shown-as').textContent).toContain('March 2024')

    await setValue('issue-editor-month', '6')
    await setValue('issue-editor-number', '142')
    expect(field('issue-editor-shown-as').textContent).toContain('June 2024 #142')
    await submit()

    expect(JSON.parse(String(mocks.api.mock.calls[0]![1]!.body))).toEqual({
      issueDate: '2024-06-01',
      precision: 'month',
      issueNumber: '142',
      issueVolume: null,
      kind: 'regular',
      label: null,
      issueEndDate: null,
      issueNumberEnd: null,
    })
    expect(wrapper.emitted('saved')).toEqual([[{ id: 7, title: 'Wired - June 2024 #142' }]])
    wrapper.unmount()
  })

  it('takes the second half of a double issue: its last month, last day and second number', async () => {
    mocks.api.mockResolvedValue(response({ id: 7 }))
    const wrapper = mountDialog({ ...march, issueDate: '2024-11-01', label: 'November 2024' })
    await flushPromises()
    const offered = [...field<HTMLSelectElement>('issue-editor-end-month').options].map((option) => option.textContent?.trim())
    expect(offered.slice(0, 3)).toEqual(['Not a double issue', 'Runs to December 2024', 'Runs to January 2025'])
    expect(offered).toHaveLength(12)

    await setValue('issue-editor-end-month', '1')
    await setValue('issue-editor-number', '7')
    await setValue('issue-editor-number-end', '8')
    expect(field('issue-editor-shown-as').textContent).toContain('November-January 2024-25 #7-8')
    await submit()
    expect(JSON.parse(String(mocks.api.mock.calls[0]![1]!.body))).toMatchObject({ issueEndDate: '2025-01-01', issueNumber: '7', issueNumberEnd: '8' })

    // Moving the first month onto the last leaves a single issue.
    await setValue('issue-editor-month', '1')
    expect(field<HTMLSelectElement>('issue-editor-end-month').value).toBe('')

    await setValue('issue-editor-precision', 'day')
    await setValue('issue-editor-day', '2025-11-08')
    await setValue('issue-editor-end-day', '2025-11-14')
    expect(field('issue-editor-shown-as').textContent).toContain('8-14 November 2025 #7-8')
    await setValue('issue-editor-end-day', '2025-11-01')
    expect(document.body.textContent).toContain('The last day comes after the first.')
    expect(field<HTMLButtonElement>('issue-editor-save').disabled).toBe(true)

    await setValue('issue-editor-end-day', '')
    await setValue('issue-editor-number-end', '3')
    expect(document.body.textContent).toContain('The second number of a double issue comes after the first.')
    expect(field<HTMLButtonElement>('issue-editor-save').disabled).toBe(true)
    wrapper.unmount()
  })

  it('will not save a number that is not whole, and says why', async () => {
    const wrapper = mountDialog()
    await flushPromises()

    await setValue('issue-editor-number', '14b')

    expect(field<HTMLButtonElement>('issue-editor-save').disabled).toBe(true)
    expect(document.body.textContent).toContain('Use whole numbers only.')
    wrapper.unmount()
  })

  it('offers the file name back only for an issue edited by hand, and keeps the dialog open when the file cannot be read', async () => {
    const pathIssue = mountDialog()
    await flushPromises()
    expect(field('issue-editor-reset')).toBeNull()
    pathIssue.unmount()

    mocks.api.mockResolvedValueOnce(response(null, 503))
    const wrapper = mountDialog({ ...march, kind: 'special', source: 'manual' })
    await flushPromises()
    field<HTMLButtonElement>('issue-editor-reset').click()
    await flushPromises()

    expect(mocks.api).toHaveBeenCalledWith('/api/v1/books/7/magazine-issue', { method: 'DELETE' })
    expect(document.body.textContent).toContain('The file could not be read, so your edit was kept.')
    expect(wrapper.emitted('saved')).toBeUndefined()
    wrapper.unmount()
  })

  it('starts a file that named no issue undated, and saves a date chosen for it', async () => {
    mocks.api.mockResolvedValueOnce(response({ id: 7 }))
    const wrapper = mountDialog(null)
    await flushPromises()
    expect(field<HTMLSelectElement>('issue-editor-precision').value).toBe('')

    await setValue('issue-editor-precision', 'year')
    expect(field('issue-editor-year').value).toBe('2024')
    await submit()

    expect(JSON.parse(String(mocks.api.mock.calls[0]![1]!.body))).toMatchObject({ issueDate: '2024-01-01', precision: 'year' })
    wrapper.unmount()
  })

  describe('suggest from cover', () => {
    const doubleIssue: MagazineIssueCoverReading = {
      printed: { date: 'NOV/DEC 2020', number: null, volume: 'Vol. 22', kind: null },
      issue: {
        issueDate: '2020-11-01',
        precision: 'month',
        issueNumber: null,
        issueVolume: '22',
        kind: 'regular',
        label: 'November-December 2020 Vol. 22',
      },
    }

    async function suggest() {
      field<HTMLButtonElement>('issue-editor-suggest').click()
      await flushPromises()
    }

    it('is offered only while the server has it on', async () => {
      const off = mountDialog()
      await flushPromises()
      expect(field('issue-editor-suggest')).toBeNull()
      off.unmount()

      mocks.coverReadingOn = true
      const on = mountDialog()
      await flushPromises()
      expect(field('issue-editor-suggest').textContent).toContain('Suggest from cover')
      on.unmount()
    })

    it('fills the form from the cover for checking, and saves nothing until saved', async () => {
      mocks.coverReadingOn = true
      mocks.api.mockResolvedValueOnce(response(doubleIssue))
      const wrapper = mountDialog()
      await flushPromises()
      await suggest()

      expect(mocks.api).toHaveBeenCalledTimes(1)
      expect(mocks.api.mock.calls[0]![0]).toBe('/api/v1/books/7/magazine-issue/cover-reading')
      expect(mocks.api.mock.calls[0]![1]!.method).toBe('POST')
      expect(field<HTMLSelectElement>('issue-editor-month').value).toBe('11')
      expect(field('issue-editor-year').value).toBe('2020')
      expect(field('issue-editor-volume').value).toBe('22')
      expect(field('issue-editor-shown-as').textContent).toContain('November-December 2020 Vol. 22')
      expect(field('issue-editor-cover-note').textContent).toContain('Read on the cover: "NOV/DEC 2020", "Vol. 22".')
      expect(field('issue-editor-cover-note').textContent).toContain('Check it against the cover before saving.')
      expect(wrapper.emitted('saved')).toBeUndefined()
      wrapper.unmount()
    })

    it('opens with a reading from the review list already filled in, without reading the cover again', async () => {
      mocks.coverReadingOn = true
      const wrapper = mount(MagazineIssueEditorDialog, {
        props: { open: true, bookId: 7, magazine: 'Wired', issue: march, fallbackYear: 2024, reading: doubleIssue },
        attachTo: document.body,
      })
      await flushPromises()

      expect(mocks.api).not.toHaveBeenCalled()
      expect(field<HTMLSelectElement>('issue-editor-month').value).toBe('11')
      expect(field('issue-editor-volume').value).toBe('22')
      expect(field('issue-editor-cover-note').textContent).toContain('Read on the cover: "NOV/DEC 2020", "Vol. 22".')
      wrapper.unmount()
    })

    it('says when the cover gives nothing to go by, or could not be read, and leaves the form alone', async () => {
      mocks.coverReadingOn = true
      mocks.api
        .mockResolvedValueOnce(response({ printed: { date: null, number: null, volume: null, kind: 'Special Edition' }, issue: null }))
        .mockResolvedValueOnce(response({ message: 'Budget', errorCode: 'COVER_READING_BUDGET' }, 403))
      const wrapper = mountDialog()
      await flushPromises()

      await suggest()
      expect(field('issue-editor-cover-note').textContent).toContain('No date or number could be read on the cover.')
      expect(field<HTMLSelectElement>('issue-editor-month').value).toBe('3')

      await suggest()
      expect(field('issue-editor-cover-note').textContent).toContain("This month's AI budget is used up.")
      expect(field('issue-editor-shown-as').textContent).toContain('March 2024')
      wrapper.unmount()
    })
  })
})
