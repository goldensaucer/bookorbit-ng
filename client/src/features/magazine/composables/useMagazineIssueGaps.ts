import { ref, watch, type Ref } from 'vue'
import type { MagazineIssueGaps, MagazineIssueGapsResponse } from '@bookorbit/types'
import { api } from '@/lib/api'

export type MagazineIssueGapsState = 'idle' | 'loading' | 'failed' | 'loaded'

/**
 * A magazine's possible gaps, asked for only while `enabled` says the page shows them, since the
 * server reads every issue of the run to work them out. `gaps` is null once loaded when the issues
 * show no numbering or rhythm to go by.
 */
export function useMagazineIssueGaps(options: { seriesId: Ref<number | null>; libraryId: Ref<number | null>; enabled: Ref<boolean> }) {
  const gaps = ref<MagazineIssueGaps | null>(null)
  const state = ref<MagazineIssueGapsState>('idle')
  let requestToken = 0

  async function load() {
    const token = ++requestToken
    const seriesId = options.seriesId.value
    gaps.value = null
    if (!options.enabled.value || seriesId == null) {
      state.value = 'idle'
      return
    }
    state.value = 'loading'
    try {
      const query = options.libraryId.value ? `?libraryId=${options.libraryId.value}` : ''
      const response = await api(`/api/v1/series/${seriesId}/issue-gaps${query}`)
      if (!response.ok) throw new Error(`Failed to fetch issue gaps: ${response.status}`)
      const data = (await response.json()) as MagazineIssueGapsResponse
      if (token !== requestToken) return
      gaps.value = data.issueGaps
      state.value = 'loaded'
    } catch {
      if (token === requestToken) state.value = 'failed'
    }
  }

  watch([options.seriesId, options.libraryId, options.enabled], load, { immediate: true })

  return { gaps, state, reload: load }
}
