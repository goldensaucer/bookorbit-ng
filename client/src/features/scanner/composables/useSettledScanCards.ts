import { getCurrentInstance, onActivated, onDeactivated, onScopeDispose, watch, type Ref } from 'vue'

/** Books a scan streams in come in bursts, so the page waits for a little more of one before it reads. */
export const SETTLE_DELAY_MS = 1500
/** The page is read again at most this often, and less often where a read is slow: one part reading to nine parts rest. */
export const SETTLE_MIN_REST_MS = 5000
const SETTLE_REST_PER_READ = 9
/** Tries after a read that failed or was cut short, each after twice the rest of the one before. */
export const SETTLE_MAX_RETRIES = 5

export interface SettledScanCardsOptions {
  libraryId: Ref<number | null>
  /** The page shows one card per series. A flat page has nothing to settle. */
  enabled: Ref<boolean>
  /** Reads the rows on screen again. Resolves once they are shown, or with false when they could not be. */
  refresh: () => Promise<boolean>
}

/**
 * Keeps the cards of a page that shows one per series right while a scan adds books to them. A card
 * counts an arriving book at once, but which covers it shows, where it stands and which series are new
 * only the server can say. `settleSoon` has the rows on screen read again shortly after. The last call
 * is always followed by a read, and a read that fails by another, so the page ends as the scan left it.
 */
export function useSettledScanCards(options: SettledScanCardsOptions) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let reading = false
  let wanted = false
  let hidden = false
  let disposed = false
  let restUntil = 0
  let failures = 0

  function cancel() {
    if (timer) clearTimeout(timer)
    timer = null
    wanted = false
  }

  function settleSoon() {
    if (disposed || !options.enabled.value) return
    if (reading || hidden) {
      wanted = true
      return
    }
    timer ??= setTimeout(settle, Math.max(SETTLE_DELAY_MS, restUntil - Date.now()))
  }

  async function settle() {
    timer = null
    if (!options.enabled.value) return
    reading = true
    const readFor = options.libraryId.value
    const startedAt = Date.now()
    const shown = await options.refresh().catch(() => false)
    reading = false
    if (options.libraryId.value === readFor) {
      failures = shown ? 0 : failures + 1
      const rest = shown ? Math.max(SETTLE_MIN_REST_MS, (Date.now() - startedAt) * SETTLE_REST_PER_READ) : SETTLE_MIN_REST_MS * 2 ** (failures - 1)
      restUntil = Date.now() + rest
      if (!shown && failures <= SETTLE_MAX_RETRIES) wanted = true
    }
    settleIfWanted()
  }

  function settleIfWanted() {
    if (!wanted) return
    wanted = false
    settleSoon()
  }

  watch(options.libraryId, () => {
    cancel()
    restUntil = 0
    failures = 0
  })
  onScopeDispose(() => {
    cancel()
    disposed = true
  })

  if (getCurrentInstance()) {
    onDeactivated(() => {
      hidden = true
      if (!timer) return
      cancel()
      wanted = true
    })
    onActivated(() => {
      hidden = false
      settleIfWanted()
    })
  }

  return { settleSoon }
}
