import { computed, onScopeDispose, ref, toValue, type MaybeRefOrGetter } from 'vue'
import type { DiscoveryShelves } from '@bookorbit/types'
import { fetchDiscoveryShelves } from '../api/discover.api'

/** A shelf about one finished book, or about one genre the reader finishes books in. */
export type DiscoverGroupKind = 'because-you-read' | 'suggested-genre'

/** Why such a shelf has nothing on it. `noGroup`: no book or genre is left that would fill a shelf in this place. */
export type DiscoverGroupEmptyReason = 'noReads' | 'notLookedUp' | 'noGroup'

// Shared by every such shelf on screen, so a dashboard with several is filled by one request. It is
// dropped when the last of them goes, so a later visit, or another reader, starts from nothing.
const shelves = ref<DiscoveryShelves | null>(null)
const loading = ref(true)
const failed = ref(false)
let request: Promise<void> | null = null
let generation = 0
let consumers = 0

function load(): Promise<void> {
  if (request) return request
  const mine = ++generation
  loading.value = shelves.value === null
  failed.value = false
  const current = fetchDiscoveryShelves()
    .then((next) => {
      if (mine === generation) shelves.value = next
    })
    .catch(() => {
      if (mine === generation) failed.value = true
    })
    .finally(() => {
      if (mine !== generation) return
      loading.value = false
      request = null
    })
  request = current
  return current
}

function release(): void {
  consumers--
  if (consumers > 0) return
  generation++
  request = null
  shelves.value = null
  loading.value = true
  failed.value = false
}

/**
 * One shelf of the reader's grouped suggestions: the group at `position` among those of its kind,
 * so the first such shelf on a page shows the most telling group and the next one the next. Like
 * the plain suggestions shelf it shows what Discover has stored and never starts a refresh.
 */
export function useDiscoverGroupShelf(kind: DiscoverGroupKind, position: MaybeRefOrGetter<number>, limit: MaybeRefOrGetter<number>) {
  consumers++
  onScopeDispose(release)

  const group = computed(() => {
    const current = shelves.value
    if (!current) return null
    const at = toValue(position)
    if (kind === 'because-you-read') {
      const shelf = current.becauseYouRead[at]
      return shelf ? { subject: shelf.seed.title, books: shelf.books } : null
    }
    const shelf = current.suggestedGenres[at]
    return shelf ? { subject: shelf.genre, books: shelf.books } : null
  })

  const books = computed(() => (group.value?.books ?? []).slice(0, Math.max(0, toValue(limit))))
  /** The finished book's title or the genre this shelf is about, once known. */
  const subject = computed(() => group.value?.subject ?? null)

  const emptyReason = computed<DiscoverGroupEmptyReason | null>(() => {
    const current = shelves.value
    if (!current || books.value.length > 0) return null
    if (current.finishedCount === 0) return 'noReads'
    return current.lastRefreshedAt === null ? 'notLookedUp' : 'noGroup'
  })

  return { books, subject, emptyReason, loading, failed, load }
}
