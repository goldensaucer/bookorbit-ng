import { computed, getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { OpenIssueDaysResponse, PickIssueDayOrder, SixDigitDayOrder } from '@bookorbit/types'
import { api } from '@/lib/api'

const CONTINUING_POLL_MS = 3_000

/**
 * A newspaper's undated files whose six-digit names read as two days, and the choice that settles
 * them: dating one file by an order has the title's other names follow it. Asked for only while
 * `enabled`, on a newspaper's page for someone who may edit it. While the title's files are still
 * being read again, what is open is asked again until they are done, since some may yet be dated.
 */
export function useOpenIssueDays(options: { seriesId: Ref<number | null>; libraryId: Ref<number | null>; enabled: Ref<boolean> }) {
  const open = ref<OpenIssueDaysResponse | null>(null)
  const picking = ref<SixDigitDayOrder | null>(null)
  const failed = ref(false)
  /** The title's files are still being read again in the background, after a choice here or an edit elsewhere. */
  const continuing = computed(() => open.value?.continuing ?? false)
  let requestToken = 0
  let timer: ReturnType<typeof setTimeout> | null = null

  function clearTimer() {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  async function load() {
    const token = ++requestToken
    clearTimer()
    const seriesId = options.seriesId.value
    if (!options.enabled.value || seriesId == null) {
      open.value = null
      return
    }
    try {
      const library = options.libraryId.value ? `&libraryId=${options.libraryId.value}` : ''
      const response = await api(`/api/v1/magazine-issues/open-days?seriesId=${seriesId}${library}`)
      if (!response.ok) throw new Error(`Failed to fetch open issue days: ${response.status}`)
      const data = (await response.json()) as OpenIssueDaysResponse
      if (token !== requestToken) return
      open.value = data
      if (data.continuing) timer = setTimeout(load, CONTINUING_POLL_MS)
    } catch {
      // The panel is an offer, so a page that cannot ask simply goes without it.
      if (token === requestToken) open.value = null
    }
  }

  /** Dates the example file by `order`. Resolves whether the choice was saved. */
  async function pick(order: SixDigitDayOrder): Promise<boolean> {
    const example = open.value?.example
    if (!example || picking.value) return false
    picking.value = order
    failed.value = false
    try {
      const body: PickIssueDayOrder = { order }
      const response = await api(`/api/v1/books/${example.bookId}/magazine-issue/day-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error(`Failed to choose the day order: ${response.status}`)
      await load()
      return true
    } catch {
      failed.value = true
      return false
    } finally {
      picking.value = null
    }
  }

  watch([options.seriesId, options.libraryId, options.enabled], load, { immediate: true })

  if (getCurrentScope()) {
    onScopeDispose(() => {
      requestToken += 1
      clearTimer()
    })
  }

  return { open, picking, failed, continuing, pick, reload: load }
}
