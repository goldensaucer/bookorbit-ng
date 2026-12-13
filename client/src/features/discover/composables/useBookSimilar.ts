import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { DiscoveryBookSimilar } from '@bookorbit/types'
import { fetchBookSimilar, requestBookSimilar } from '../api/discover.api'

interface BookSimilarOptions {
  /** Off for a book that has no such list, such as a magazine issue. */
  enabled?: MaybeRefOrGetter<boolean>
  /** Whether the viewer has the list in front of them. */
  shown?: MaybeRefOrGetter<boolean>
}

/**
 * What readers of one library book also enjoyed that the viewer does not have. Opening a book reads
 * only what the server has stored. Goodreads is asked once the list is `shown` and nothing is stored
 * for the book, so a page that is only passed through sends nothing out.
 */
export function useBookSimilar(bookId: MaybeRefOrGetter<number>, options: BookSimilarOptions = {}) {
  const { enabled = true, shown = false } = options
  const result = ref<DiscoveryBookSimilar | null>(null)
  const asking = ref(false)
  const askFailed = ref(false)
  /** Set once Goodreads has been asked about this book, so its answer stays on screen even when it is empty. */
  const asked = ref(false)
  let generation = 0
  /** A question that failed is not put again unasked: the viewer has `ask` for that. */
  let askedUnprompted = false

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
    askedUnprompted = false
    if (!toValue(enabled)) return
    try {
      const next = await fetchBookSimilar(toValue(bookId))
      if (mine !== generation) return
      result.value = next
      askOnceShown()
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

  function askOnceShown(): void {
    const current = result.value
    if (askedUnprompted || !toValue(shown) || current?.state !== 'not_fetched' || !current.canFetch) return
    askedUnprompted = true
    void ask()
  }

  watch(() => [toValue(bookId), toValue(enabled)] as const, load, { immediate: true })
  watch(() => toValue(shown), askOnceShown)

  return { books, state, offered, asking, askFailed, ask }
}
