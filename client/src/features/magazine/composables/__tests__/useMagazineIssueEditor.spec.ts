import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MagazineIssueInput } from '@bookorbit/types'
import { useMagazineIssueEditor } from '../useMagazineIssueEditor'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

const june: MagazineIssueInput = { issueDate: '2024-06-01', precision: 'month', issueNumber: null, issueVolume: null, kind: 'special', label: null }
const response = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value })

beforeEach(() => {
  mocks.api.mockReset()
})

describe('useMagazineIssueEditor', () => {
  it('saves the issue to its book and resolves the book it gives back', async () => {
    mocks.api.mockResolvedValueOnce(response({ id: 7, title: 'Wired - June 2024' }))
    const editor = useMagazineIssueEditor()

    const saving = editor.save(7, june)
    expect(editor.busy.value).toBe(true)

    await expect(saving).resolves.toEqual({ id: 7, title: 'Wired - June 2024' })
    expect(mocks.api).toHaveBeenCalledWith('/api/v1/books/7/magazine-issue', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(june),
    })
    expect(editor.busy.value).toBe(false)
    expect(editor.failure.value).toBeNull()
  })

  it('says the save failed when the server refuses it, and clears that on request', async () => {
    mocks.api.mockResolvedValueOnce(response({ message: 'bad date' }, 400))
    const editor = useMagazineIssueEditor()

    await expect(editor.save(7, june)).resolves.toBeNull()
    expect(editor.failure.value).toBe('save')

    editor.clearFailure()
    expect(editor.failure.value).toBeNull()
  })

  it('resets the issue to its file, and says so when the file cannot be read', async () => {
    mocks.api
      .mockResolvedValueOnce(response({ id: 7 }))
      .mockResolvedValueOnce(response(null, 503))
      .mockRejectedValueOnce(new Error('offline'))
    const editor = useMagazineIssueEditor()

    await expect(editor.reset(7)).resolves.toEqual({ id: 7 })
    expect(mocks.api).toHaveBeenCalledWith('/api/v1/books/7/magazine-issue', { method: 'DELETE' })

    await editor.reset(7)
    expect(editor.failure.value).toBe('fileUnreadable')

    await editor.reset(7)
    expect(editor.failure.value).toBe('reset')
  })
})
