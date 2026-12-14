import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MagazineIssue } from '@bookorbit/types'
import { setI18nLocale } from '@/i18n'
import MagazineIssueEditorDialog from '../MagazineIssueEditorDialog.vue'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({
  api: (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === '/api/v1/magazine-issues/cover-reading'
      ? Promise.resolve({ ok: true, status: 200, json: async () => ({ enabled: false }) })
      : mocks.api(input, init),
}))

const paper: MagazineIssue = {
  issueDate: '2025-11-08',
  precision: 'day',
  issueNumber: null,
  issueVolume: null,
  kind: 'regular',
  label: '8 November 2025',
  source: 'path',
}
const sport: MagazineIssue = { ...paper, kind: 'supplement', label: '8 November 2025 · Sport', issueEdition: 'Sport' }

function mountDialog(issue: MagazineIssue, newspaper: boolean) {
  return mount(MagazineIssueEditorDialog, {
    props: { open: true, bookId: 7, magazine: 'The Courier', issue, fallbackYear: 2025, newspaper },
    attachTo: document.body,
  })
}

function field(testId: string): HTMLInputElement | null {
  return document.body.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)
}

async function setValue(testId: string, value: string) {
  const element = field(testId)!
  element.value = value
  element.dispatchEvent(new Event('input'))
  await flushPromises()
}

async function submit() {
  document.body.querySelector('[role="dialog"] form')!.dispatchEvent(new Event('submit'))
  await flushPromises()
}

const sentBody = () => JSON.parse(String(mocks.api.mock.calls[0]![1]!.body)) as Record<string, unknown>

beforeEach(async () => {
  mocks.api.mockReset()
  mocks.api.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: 7 }) })
  await setI18nLocale('en')
})
afterEach(() => {
  document.body.innerHTML = ''
})

describe('MagazineIssueEditorDialog for a newspaper issue', () => {
  it("offers the edition, shows it in what the issue will be called, and saves it with the issue's other facts", async () => {
    const wrapper = mountDialog(paper, true)
    await flushPromises()
    expect(field('issue-editor-edition')!.value).toBe('')
    expect(document.body.textContent).toContain('Leave empty for the paper itself.')

    await setValue('issue-editor-edition', 'Evening')
    expect(field('issue-editor-shown-as')!.textContent).toContain('8 November 2025 · Evening')
    await submit()

    expect(sentBody()).toMatchObject({ issueDate: '2025-11-08', precision: 'day', kind: 'regular', label: null, issueEdition: 'Evening' })
    wrapper.unmount()
  })

  it('opens on the edition a file gave, and sends none once it is cleared', async () => {
    const wrapper = mountDialog(sport, true)
    await flushPromises()
    expect(field('issue-editor-edition')!.value).toBe('Sport')
    expect(field('issue-editor-shown-as')!.textContent).toContain('8 November 2025 · Sport')

    await setValue('issue-editor-edition', '')
    expect(field('issue-editor-shown-as')!.textContent).toContain('8 November 2025')
    await submit()

    expect(sentBody()).not.toHaveProperty('issueEdition')
    wrapper.unmount()
  })

  it('says what an edition may hold, and saves nothing until it does', async () => {
    const wrapper = mountDialog(sport, true)
    await flushPromises()

    await setValue('issue-editor-edition', 'Sport / Racing')
    expect(field('issue-editor-edition')!.getAttribute('aria-invalid')).toBe('true')
    expect(document.body.textContent).toContain('Use letters, numbers and plain punctuation, with at least one letter.')
    await submit()

    expect(mocks.api).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('has no edition field for a magazine issue, and sends no edition for one', async () => {
    const wrapper = mountDialog({ ...paper, precision: 'month', issueDate: '2025-11-01', label: 'November 2025' }, false)
    await flushPromises()
    expect(field('issue-editor-edition')).toBeNull()

    await setValue('issue-editor-number', '142')
    await submit()

    expect(sentBody()).not.toHaveProperty('issueEdition')
    wrapper.unmount()
  })
})
