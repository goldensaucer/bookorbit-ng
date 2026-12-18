import type { SeriesKind } from '@bookorbit/types'
import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router'

/** A magazine's issues are on its series page here, so every kind of series opens the same page. */
export function seriesLocation(seriesId: number, _kind?: SeriesKind | null, query?: LocationQueryRaw): RouteLocationRaw {
  return { name: 'series-detail', params: { seriesId }, ...(query ? { query } : {}) }
}
