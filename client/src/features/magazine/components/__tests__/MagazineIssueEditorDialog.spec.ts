import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MagazineIssue } from '@bookorbit/types'
import { setI18nLocale } from '@/i18n'
import MagazineIssueEditorDialog from '../MagazineIssueEditorDialog.vue'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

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
    })
    expect(wrapper.emitted('saved')).toEqual([[{ id: 7, title: 'Wired - June 2024 #142' }]])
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
})
