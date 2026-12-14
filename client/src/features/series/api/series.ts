import { api } from '@/lib/api'
import type { IssuePeriod, SeriesBookIdsResponse, SeriesBookSort, SeriesBooksPage, SeriesPage, SeriesUnitClass } from '@bookorbit/types'
import type { CompletionStatus, SeriesListSort, SortDirection } from '../types/series'

type ListSeriesParams = {
  q?: string
  page: number
  size: number
  sort: SeriesListSort
  order: SortDirection
  libraryId?: number | null
  completionStatus?: CompletionStatus | null
  author?: string | null
}

type ListSeriesBooksParams = {
  page: number
  size: number
  sort: SeriesBookSort
  /** Omitted, the server lists in the series' own direction: newest first for a magazine in issue order. */
  order?: SortDirection
  libraryId?: number | null
  /** Folds linked editions into one card. Servers without editions support reject it. */
  collapseLinked?: boolean
  /** Volumes (with unclassified books) or chapters (with issues); omitted lists every book. */
  unit?: SeriesUnitClass | null
  /** Asks for a magazine's year runs with the first page, which read its whole listing. */
  withIssueYears?: boolean
  /** Lets a long newspaper answer with one month and its month counts, in place of its whole run. */
  withIssueMonths?: boolean
  /** The month of a newspaper's run to list, as `2025-11`, or `undated`. */
  issuePeriod?: IssuePeriod | null
}

function toQuery(params: Record<string, unknown>): string {
  const entries = Object.entries(params).filter(([, v]) => v != null && v !== '')
  return new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()
}

export async function fetchSeries(params: ListSeriesParams): Promise<SeriesPage> {
  const qs = toQuery(params)
  const res = await api(`/api/v1/series?${qs}`)
  if (!res.ok) throw new Error(`Failed to fetch series: ${res.status}`)
  return res.json()
}

export async function fetchSeriesBooks(seriesId: number, params: ListSeriesBooksParams): Promise<SeriesBooksPage> {
  const qs = toQuery({
    ...params,
    collapseLinked: params.collapseLinked ? 'true' : undefined,
    withIssueYears: params.withIssueYears ? 'true' : undefined,
    withIssueMonths: params.withIssueMonths ? 'true' : undefined,
  })
  const res = await api(`/api/v1/series/${seriesId}/books?${qs}`)
  if (!res.ok) throw new Error(`Failed to fetch series books: ${res.status}`)
  return res.json()
}

/** Every book of a series by id, in its listing's order: what a page holding one month of it cannot give. */
export async function fetchSeriesBookIds(
  seriesId: number,
  params: { sort: SeriesBookSort; order: SortDirection; libraryId?: number | null },
): Promise<SeriesBookIdsResponse> {
  const res = await api(`/api/v1/series/${seriesId}/book-ids?${toQuery(params)}`)
  if (!res.ok) throw new Error(`Failed to fetch series book ids: ${res.status}`)
  return res.json()
}
