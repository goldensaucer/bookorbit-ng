import type { RouteLocationRaw } from 'vue-router'
import type { DiscoverySuggestion } from '@bookorbit/types'

export function goodreadsUrl(suggestion: Pick<DiscoverySuggestion, 'goodreadsBookId'>): string {
  return `https://www.goodreads.com/book/show/${encodeURIComponent(suggestion.goodreadsBookId)}`
}

/** Hardcover has no id for a Goodreads book, so the link is a search for it there. */
export function hardcoverSearchUrl(suggestion: Pick<DiscoverySuggestion, 'title' | 'author'>): string {
  const query = [suggestion.title, suggestion.author].filter(Boolean).join(' ')
  return `https://hardcover.app/search?q=${encodeURIComponent(query)}`
}

/** Opens the request search already looking for the book. */
export function requestRoute(suggestion: Pick<DiscoverySuggestion, 'title' | 'author'>): RouteLocationRaw {
  return {
    name: 'book-requests',
    query: { tab: 'search', title: suggestion.title, ...(suggestion.author ? { author: suggestion.author } : {}) },
  }
}

export const DISCOVER_FILTERS = ['all', 'new', 'owned'] as const
export type DiscoverFilter = (typeof DISCOVER_FILTERS)[number]

export function matchesFilter(suggestion: Pick<DiscoverySuggestion, 'libraryBook'>, filter: DiscoverFilter): boolean {
  if (filter === 'new') return suggestion.libraryBook === null
  if (filter === 'owned') return suggestion.libraryBook !== null
  return true
}
