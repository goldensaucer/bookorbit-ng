import { getCurrentScope, onScopeDispose, ref } from 'vue'
import {
  MAGAZINE_COVER_READING_ERROR_CODES,
  type MagazineCoverReadingErrorCode,
  type MagazineIssueCoverReading,
  type MagazineIssueCoverReadingStatus,
} from '@bookorbit/types'
import { api } from '@/lib/api'

async function failureCode(response: Response): Promise<MagazineCoverReadingErrorCode> {
  try {
    const { errorCode } = (await response.json()) as { errorCode?: unknown }
    const known: readonly unknown[] = MAGAZINE_COVER_READING_ERROR_CODES
    return known.includes(errorCode) ? (errorCode as MagazineCoverReadingErrorCode) : 'COVER_READING_PROVIDER'
  } catch {
    return 'COVER_READING_PROVIDER'
  }
}

/**
 * Reads an issue's date and number off its cover with the server's AI, for the issue editor to fill
 * in. `available` says whether the admin turned the feature on; a reading nobody waits for any more
 * is cancelled, so it stops spending.
 */
export function useMagazineIssueCoverReading() {
  const available = ref(false)
  const reading = ref(false)
  const result = ref<MagazineIssueCoverReading | null>(null)
  const failure = ref<MagazineCoverReadingErrorCode | null>(null)
  let controller: AbortController | null = null

  async function checkAvailable() {
    try {
      const response = await api('/api/v1/magazine-issues/cover-reading')
      available.value = response.ok && ((await response.json()) as MagazineIssueCoverReadingStatus).enabled === true
    } catch {
      available.value = false
    }
  }

  async function read(bookId: number): Promise<MagazineIssueCoverReading | null> {
    clear()
    const current = new AbortController()
    controller = current
    reading.value = true
    try {
      const response = await api(`/api/v1/books/${bookId}/magazine-issue/cover-reading`, { method: 'POST', signal: current.signal })
      const answer = response.ok ? ((await response.json()) as MagazineIssueCoverReading) : null
      if (current.signal.aborted) return null
      if (!answer) failure.value = await failureCode(response)
      result.value = answer
      return answer
    } catch {
      if (!current.signal.aborted) failure.value = 'COVER_READING_PROVIDER'
      return null
    } finally {
      if (controller === current) {
        controller = null
        reading.value = false
      }
    }
  }

  function clear() {
    controller?.abort()
    controller = null
    reading.value = false
    result.value = null
    failure.value = null
  }

  if (getCurrentScope()) onScopeDispose(clear)

  return { available, reading, result, failure, checkAvailable, read, clear }
}
