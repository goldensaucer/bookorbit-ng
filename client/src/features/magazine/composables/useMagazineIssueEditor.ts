import { ref } from 'vue'
import type { BookDetail, MagazineIssueInput } from '@bookorbit/types'
import { api } from '@/lib/api'

export type MagazineIssueEditorFailure = 'save' | 'reset' | 'fileUnreadable'

/** Saves an issue edited on its book page, or hands it back to what its file says. Resolves the updated book. */
export function useMagazineIssueEditor() {
  const busy = ref(false)
  const failure = ref<MagazineIssueEditorFailure | null>(null)

  async function send(bookId: number, init: RequestInit, failed: MagazineIssueEditorFailure): Promise<BookDetail | null> {
    busy.value = true
    failure.value = null
    try {
      const response = await api(`/api/v1/books/${bookId}/magazine-issue`, init)
      if (!response.ok) {
        failure.value = response.status === 503 ? 'fileUnreadable' : failed
        return null
      }
      return (await response.json()) as BookDetail
    } catch {
      failure.value = failed
      return null
    } finally {
      busy.value = false
    }
  }

  function save(bookId: number, issue: MagazineIssueInput): Promise<BookDetail | null> {
    return send(bookId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(issue) }, 'save')
  }

  function reset(bookId: number): Promise<BookDetail | null> {
    return send(bookId, { method: 'DELETE' }, 'reset')
  }

  function clearFailure() {
    failure.value = null
  }

  return { busy, failure, save, reset, clearFailure }
}
