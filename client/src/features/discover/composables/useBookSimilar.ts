import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { DiscoveryBookSimilar } from '@bookorbit/types'
import { fetchBookSimilar, requestBookSimilar } from '../api/discover.api'

/**
 * What readers of one library book also enjoyed that the viewer does not have. Opening a book reads
 * only what the server has stored; Goodreads is asked when `ask` is called, never on its own.
 */
export function useBookSimilar(bookId: MaybeRefOrGetter<number>, enabled: MaybeRefOrGetter<boolean> = true) {
  const result = ref<DiscoveryBookSimilar | null>(null)
  const asking = ref(false)
  const askFailed = ref(false)
  /** Set once the viewer has asked about this book, so its answer stays on screen even when it is empty. */
  const asked = ref(false)
  let generation = 0

  const books = computed(() => result.value?.books ?? [])
  const state = computed(() => result.value?.state ?? null)

  /** Whether there is anything to offer: books to show, a question that can be asked, or the answer to one just asked. */
  const offered = computed(() => {
    const current = result.value
    if (!current) return false
    if (asked.value) return true
    if (current.state === 'ready') return current.books.length > 0
    return current.state === 'not_fetched' && current.canFetch
  })

  async function load(): Promise<void> {
    const mine = ++generation
    result.value = null
    asking.value = false
    askFailed.value = false
    asked.value = false
    if (!toValue(enabled)) return
    try {
      const next = await fetchBookSimilar(toValue(bookId))
      if (mine === generation) result.value = next
    } catch {
      // A book page works without this shelf, so a failed read leaves it out.
    }
  }

  async function ask(): Promise<void> {
    if (asking.value || !result.value) return
    const mine = generation
    asking.value = true
    askFailed.value = false
    try {
      const next = await requestBookSimilar(toValue(bookId))
      if (mine !== generation) return
      result.value = next
      asked.value = true
    } catch {
      if (mine === generation) askFailed.value = true
    } finally {
      if (mine === generation) asking.value = false
    }
  }

  watch(() => [toValue(bookId), toValue(enabled)] as const, load, { immediate: true })

  return { books, state, offered, asking, askFailed, ask }
}
