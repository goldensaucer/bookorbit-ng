import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue'
import type { DiscoveryOverview } from '@bookorbit/types'
import { fetchDiscoveryOverview } from '../api/discover.api'

/** Why the shelf has nothing on it: nothing finished, nothing looked up yet, or nothing left to suggest. */
export type DiscoverShelfEmptyReason = 'noReads' | 'notLookedUp' | 'nothing'

/**
 * The reader's suggestions that are not in their library, for a shelf elsewhere in the app. It
 * shows what Discover has stored and never starts a refresh: only the Discover page asks Goodreads.
 */
export function useDiscoverShelf(limit: MaybeRefOrGetter<number>) {
  const overview = ref<DiscoveryOverview | null>(null)
  const loading = ref(true)
  const failed = ref(false)

  const books = computed(() =>
    (overview.value?.suggestions ?? []).filter((suggestion) => suggestion.libraryBook === null).slice(0, Math.max(0, toValue(limit))),
  )

  const emptyReason = computed<DiscoverShelfEmptyReason | null>(() => {
    const current = overview.value
    if (!current || books.value.length > 0) return null
    if (current.seeds.total === 0) return 'noReads'
    return current.lastRefreshedAt === null ? 'notLookedUp' : 'nothing'
  })

  async function load(): Promise<void> {
    loading.value = true
    failed.value = false
    try {
      overview.value = await fetchDiscoveryOverview()
    } catch {
      failed.value = true
    } finally {
      loading.value = false
    }
  }

  return { books, emptyReason, loading, failed, load }
}
