import type {
  DiscoveryBookSimilar,
  DiscoveryOverview,
  DiscoveryRunStatus,
  DiscoveryShelves,
  DismissDiscoverySuggestionPayload,
} from '@bookorbit/types'
import { api } from '@/lib/api'

async function readJson<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new Error(`${what} failed: ${res.status}`)
  return res.json() as Promise<T>
}

function expectOk(res: Response, what: string): void {
  if (!res.ok) throw new Error(`${what} failed: ${res.status}`)
}

export async function fetchDiscoveryOverview(signal?: AbortSignal): Promise<DiscoveryOverview> {
  return readJson(await api('/api/v1/discovery', { signal }), 'discovery overview')
}

/** The reader's suggestions grouped by finished book and by genre. Sends nothing to Goodreads. */
export async function fetchDiscoveryShelves(signal?: AbortSignal): Promise<DiscoveryShelves> {
  return readJson(await api('/api/v1/discovery/shelves', { signal }), 'discovery shelves')
}

export async function fetchDiscoveryStatus(signal?: AbortSignal): Promise<DiscoveryRunStatus> {
  return readJson(await api('/api/v1/discovery/status', { signal }), 'discovery status')
}

export async function startDiscoveryRefresh(): Promise<DiscoveryRunStatus> {
  return readJson(await api('/api/v1/discovery/refresh', { method: 'POST' }), 'discovery refresh')
}

export async function dismissDiscoverySuggestion(payload: DismissDiscoverySuggestionPayload): Promise<void> {
  const res = await api('/api/v1/discovery/dismissals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  expectOk(res, 'discovery dismiss')
}

export async function restoreDiscoverySuggestion(workId: string): Promise<void> {
  expectOk(await api(`/api/v1/discovery/dismissals/${encodeURIComponent(workId)}`, { method: 'DELETE' }), 'discovery restore')
}

export async function restoreAllDiscoverySuggestions(): Promise<void> {
  expectOk(await api('/api/v1/discovery/dismissals', { method: 'DELETE' }), 'discovery restore all')
}

/** What is stored about one book's readers. Sends nothing to Goodreads. */
export async function fetchBookSimilar(bookId: number, signal?: AbortSignal): Promise<DiscoveryBookSimilar> {
  return readJson(await api(`/api/v1/discovery/books/${bookId}/similar`, { signal }), 'discovery book similar')
}

/** Has the server ask Goodreads about one book. Answers once it has, which takes a few seconds. */
export async function requestBookSimilar(bookId: number): Promise<DiscoveryBookSimilar> {
  return readJson(await api(`/api/v1/discovery/books/${bookId}/similar`, { method: 'POST' }), 'discovery book similar request')
}
