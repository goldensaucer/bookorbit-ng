import { ref, watch, type Ref } from 'vue'
import type { OpenIssueDaysResponse, PickIssueDayOrder, PickIssueDayOrderResponse, SixDigitDayOrder } from '@bookorbit/types'
import { api } from '@/lib/api'

/**
 * A newspaper's undated files whose six-digit names read as two days, and the choice that settles
 * them: dating one file by an order has the title's other names follow it. Asked for only while
 * `enabled`, on a newspaper's page for someone who may edit it.
 */
export function useOpenIssueDays(options: { seriesId: Ref<number | null>; libraryId: Ref<number | null>; enabled: Ref<boolean> }) {
  const open = ref<OpenIssueDaysResponse | null>(null)
  const picking = ref<SixDigitDayOrder | null>(null)
  const failed = ref(false)
  /** The last choice left files still being read again, in the background. */
  const continuing = ref(false)
  let requestToken = 0

  async function load() {
    const token = ++requestToken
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
      if (token === requestToken) open.value = data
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
      continuing.value = ((await response.json()) as PickIssueDayOrderResponse).continuing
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

  return { open, picking, failed, continuing, pick, reload: load }
}
