import { onScopeDispose, ref } from 'vue'
import type { DiscoveryOverview, DiscoveryRunStatus, DiscoverySuggestion } from '@bookorbit/types'
import {
  dismissDiscoverySuggestion,
  fetchDiscoveryOverview,
  fetchDiscoveryStatus,
  restoreAllDiscoverySuggestions,
  restoreDiscoverySuggestion,
  startDiscoveryRefresh,
} from '../api/discover.api'

const POLL_MS = 2_000
/** While reader lists come in, the suggestions are reloaded this often so the page fills as the run goes. */
const RELOAD_EVERY_POLLS = 4

const IDLE: DiscoveryRunStatus = { running: false, phase: null, done: 0, total: 0 }

export function useDiscover() {
  const overview = ref<DiscoveryOverview | null>(null)
  const loading = ref(false)
  const failed = ref(false)
  const run = ref<DiscoveryRunStatus>(IDLE)

  let timer: ReturnType<typeof setTimeout> | null = null
  let polls = 0
  let disposed = false

  async function load(): Promise<void> {
    loading.value = overview.value === null
    try {
      const next = await fetchDiscoveryOverview()
      if (disposed) return
      overview.value = next
      run.value = next.run
      failed.value = false
      if (next.run.running) schedulePoll()
    } catch {
      if (overview.value === null) failed.value = true
    } finally {
      loading.value = false
    }
  }

  function schedulePoll() {
    if (timer !== null || disposed) return
    timer = setTimeout(poll, POLL_MS)
  }

  async function poll() {
    timer = null
    try {
      const status = await fetchDiscoveryStatus()
      if (disposed) return
      run.value = status
      polls++
      if (!status.running) {
        polls = 0
        await load()
        return
      }
      if (status.phase === 'lists' && polls % RELOAD_EVERY_POLLS === 0) void load()
    } catch {
      // One missed answer must not strand the progress bar; the next poll asks again.
    }
    schedulePoll()
  }

  /** False when the server would not start one. */
  async function refresh(): Promise<boolean> {
    if (run.value.running) return true
    try {
      run.value = await startDiscoveryRefresh()
      polls = 0
      schedulePoll()
      return true
    } catch {
      return false
    }
  }

  /** Loads the page, and starts the first refresh for a reader whose finished books have never been looked up. */
  async function open(): Promise<void> {
    await load()
    const current = overview.value
    if (current && current.lastRefreshedAt === null && current.seeds.total > 0 && current.goodreadsEnabled && !current.run.running) {
      await refresh()
    }
  }

  /** Takes the suggestion off the page at once and puts it back if the server refuses. */
  async function dismiss(suggestion: DiscoverySuggestion): Promise<boolean> {
    const before = overview.value
    if (!before) return false
    overview.value = {
      ...before,
      suggestions: before.suggestions.filter((entry) => entry.workId !== suggestion.workId),
      dismissedCount: before.dismissedCount + 1,
    }
    try {
      await dismissDiscoverySuggestion({ workId: suggestion.workId, title: suggestion.title })
      return true
    } catch {
      await load()
      return false
    }
  }

  async function restore(workId: string): Promise<boolean> {
    try {
      await restoreDiscoverySuggestion(workId)
      await load()
      return true
    } catch {
      return false
    }
  }

  async function restoreAll(): Promise<boolean> {
    try {
      await restoreAllDiscoverySuggestions()
      await load()
      return true
    } catch {
      return false
    }
  }

  onScopeDispose(() => {
    disposed = true
    if (timer !== null) clearTimeout(timer)
  })

  return { overview, loading, failed, run, open, load, refresh, dismiss, restore, restoreAll }
}
