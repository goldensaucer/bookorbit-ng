import type { DiscoveryOverview, DiscoveryRunStatus, DismissDiscoverySuggestionPayload } from '@bookorbit/types'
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
