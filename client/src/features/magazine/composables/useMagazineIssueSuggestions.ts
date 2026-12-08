import { getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { MagazineCoverRun, MagazineIssueSuggestion, MagazineIssueSuggestionsResponse, StartMagazineCoverRun } from '@bookorbit/types'
import { cancelBulkRun } from '@/features/jobs/lib/bulk-runs'
import { api } from '@/lib/api'
import { acceptedIssue } from '../lib/issue-suggestions'

export type IssueSuggestionsState = 'idle' | 'loading' | 'loaded' | 'failed'
/** Why a run did not start: the feature is off, one is going, nothing is left to read, the account's line is full, or anything else. */
export type CoverRunStartFailure = 'off' | 'busy' | 'none' | 'tooMany' | 'failed'

/** How often the page asks how a run is going; each answer brings the readings so far. */
export const COVER_RUN_POLL_MS = 4_000

const JSON_HEADERS = { 'Content-Type': 'application/json' }

function startFailureOf(status: number): CoverRunStartFailure {
  switch (status) {
    case 403:
      return 'off'
    case 409:
      return 'busy'
    case 400:
      return 'none'
    case 429:
      return 'tooMany'
    default:
      return 'failed'
  }
}

/**
 * The cover readings waiting on a magazine's page, and the run that reads its undated issues' covers.
 * While a run goes the page asks again every few seconds, so readings appear as they are made, and
 * once it ends `endedRun` says how it went. Accepting saves an issue the way its editor would.
 */
export function useMagazineIssueSuggestions(options: { seriesId: Ref<number | null>; libraryId: Ref<number | null>; enabled: Ref<boolean> }) {
  const data = ref<MagazineIssueSuggestionsResponse | null>(null)
  const state = ref<IssueSuggestionsState>('idle')
  const starting = ref(false)
  const startFailure = ref<CoverRunStartFailure | null>(null)
  const stopping = ref(false)
  /** The run this page followed to its end, for its outcome. */
  const endedRun = ref<MagazineCoverRun | null>(null)
  /** Books whose reading is being accepted or dismissed. */
  const busyIds = ref<ReadonlySet<number>>(new Set())
  const acceptingAll = ref<{ done: number; total: number } | null>(null)
  const actionFailed = ref(false)
  let timer: ReturnType<typeof setTimeout> | null = null
  let token = 0
  let followedRunId: string | null = null

  function clearTimer() {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  function page(): StartMagazineCoverRun | null {
    const seriesId = options.seriesId.value
    if (seriesId == null) return null
    return options.libraryId.value ? { seriesId, libraryId: options.libraryId.value } : { seriesId }
  }

  async function fetchRun(runId: string): Promise<MagazineCoverRun | null> {
    try {
      const response = await api(`/api/v1/magazine-issues/cover-runs/${runId}`)
      return response.ok ? ((await response.json()) as MagazineCoverRun) : null
    } catch {
      return null
    }
  }

  async function load(): Promise<void> {
    const current = ++token
    clearTimer()
    const target = page()
    if (!options.enabled.value || !target) {
      data.value = null
      state.value = 'idle'
      return
    }
    if (!data.value) state.value = 'loading'
    try {
      const query = new URLSearchParams({ seriesId: String(target.seriesId) })
      if (target.libraryId) query.set('libraryId', String(target.libraryId))
      const response = await api(`/api/v1/magazine-issues/suggestions?${query.toString()}`)
      if (!response.ok) throw new Error(`Failed to fetch cover readings: ${response.status}`)
      const next = (await response.json()) as MagazineIssueSuggestionsResponse
      if (current !== token) return
      if (followedRunId && next.run?.id !== followedRunId) {
        const ended = await fetchRun(followedRunId)
        if (current !== token) return
        endedRun.value = ended
        stopping.value = false
      }
      followedRunId = next.run?.id ?? null
      if (next.run) endedRun.value = null
      data.value = next
      state.value = 'loaded'
      if (next.run) timer = setTimeout(load, COVER_RUN_POLL_MS)
    } catch {
      if (current === token) state.value = 'failed'
    }
  }

  async function start(): Promise<void> {
    const target = page()
    if (!target || starting.value) return
    starting.value = true
    startFailure.value = null
    endedRun.value = null
    try {
      const response = await api('/api/v1/magazine-issues/cover-runs', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(target) })
      if (!response.ok) {
        startFailure.value = startFailureOf(response.status)
        return
      }
      const run = (await response.json()) as MagazineCoverRun
      followedRunId = run.id
      if (data.value) data.value = { ...data.value, run }
    } catch {
      startFailure.value = 'failed'
    } finally {
      starting.value = false
    }
    await load()
  }

  /** Asks the run to stop; the cover being read still finishes. */
  async function stop(): Promise<void> {
    const run = data.value?.run
    if (!run || stopping.value) return
    stopping.value = true
    try {
      await cancelBulkRun(run.id)
    } catch {
      stopping.value = false
      actionFailed.value = true
    }
    await load()
  }

  function setBusy(bookIds: readonly number[], busy: boolean) {
    const next = new Set(busyIds.value)
    for (const id of bookIds) {
      if (busy) next.add(id)
      else next.delete(id)
    }
    busyIds.value = next
  }

  function withoutReadings(bookIds: readonly number[]) {
    if (!data.value) return
    const gone = new Set(bookIds)
    const removed = data.value.suggestions.filter((suggestion) => gone.has(suggestion.book.id))
    const blanks = removed.filter((suggestion) => suggestion.reading.issue === null).length
    data.value = {
      ...data.value,
      suggestions: data.value.suggestions.filter((suggestion) => !gone.has(suggestion.book.id)),
      pending: Math.max(0, data.value.pending - removed.length),
      blank: Math.max(0, data.value.blank - blanks),
    }
  }

  async function save(suggestion: MagazineIssueSuggestion): Promise<boolean> {
    const accepted = acceptedIssue(suggestion)
    if (!accepted) return false
    const bookId = suggestion.book.id
    setBusy([bookId], true)
    try {
      const response = await api(`/api/v1/books/${bookId}/magazine-issue`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify(accepted.input),
      })
      if (!response.ok) return false
      withoutReadings([bookId])
      return true
    } catch {
      return false
    } finally {
      setBusy([bookId], false)
    }
  }

  /** Saves the issue with the reading filled in. Resolves whether it saved. */
  async function accept(suggestion: MagazineIssueSuggestion): Promise<boolean> {
    actionFailed.value = false
    const saved = await save(suggestion)
    if (!saved) actionFailed.value = true
    void load()
    return saved
  }

  /** Accepts every reading shown that gave a date or number, one at a time. Resolves how many saved. */
  async function acceptAll(): Promise<number> {
    const shown = (data.value?.suggestions ?? []).filter((suggestion) => acceptedIssue(suggestion) !== null)
    if (shown.length === 0 || acceptingAll.value) return 0
    actionFailed.value = false
    acceptingAll.value = { done: 0, total: shown.length }
    let saved = 0
    for (const [index, suggestion] of shown.entries()) {
      if (await save(suggestion)) saved += 1
      else actionFailed.value = true
      acceptingAll.value = { done: index + 1, total: shown.length }
    }
    acceptingAll.value = null
    await load()
    return saved
  }

  /** Drops readings and leaves their issues as they are. */
  async function dismiss(bookIds: readonly number[]): Promise<void> {
    if (bookIds.length === 0) return
    actionFailed.value = false
    setBusy(bookIds, true)
    try {
      const response = await api('/api/v1/magazine-issues/suggestions/dismiss', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ bookIds }),
      })
      if (response.ok) withoutReadings(bookIds)
      else actionFailed.value = true
    } catch {
      actionFailed.value = true
    } finally {
      setBusy(bookIds, false)
    }
    await load()
  }

  function reset() {
    followedRunId = null
    endedRun.value = null
    startFailure.value = null
    actionFailed.value = false
    stopping.value = false
    data.value = null
    void load()
  }

  watch([options.seriesId, options.libraryId, options.enabled], reset, { immediate: true })

  if (getCurrentScope()) {
    onScopeDispose(() => {
      token += 1
      clearTimer()
    })
  }

  return {
    data,
    state,
    starting,
    startFailure,
    stopping,
    endedRun,
    busyIds,
    acceptingAll,
    actionFailed,
    load,
    start,
    stop,
    accept,
    acceptAll,
    dismiss,
  }
}
