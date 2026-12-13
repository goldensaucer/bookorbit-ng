import type { RouteLocationRaw } from 'vue-router'
import type { DiscoveryBook, DiscoverySuggestion } from '@bookorbit/types'

export function goodreadsUrl(book: Pick<DiscoveryBook, 'goodreadsBookId'>): string {
  return `https://www.goodreads.com/book/show/${encodeURIComponent(book.goodreadsBookId)}`
}

/** Hardcover has no id for a Goodreads book, so the link is a search for it there. */
export function hardcoverSearchUrl(book: Pick<DiscoveryBook, 'title' | 'author'>): string {
  const query = [book.title, book.author].filter(Boolean).join(' ')
  return `https://hardcover.app/search?q=${encodeURIComponent(query)}`
}

/** Opens the request search already looking for the book. */
export function requestRoute(book: Pick<DiscoveryBook, 'title' | 'author'>): RouteLocationRaw {
  return {
    name: 'book-requests',
    query: { tab: 'search', title: book.title, ...(book.author ? { author: book.author } : {}) },
  }
}

export const DISCOVER_FILTERS = ['all', 'new', 'owned'] as const
export type DiscoverFilter = (typeof DISCOVER_FILTERS)[number]

export function matchesFilter(suggestion: Pick<DiscoverySuggestion, 'libraryBook'>, filter: DiscoverFilter): boolean {
  if (filter === 'new') return suggestion.libraryBook === null
  if (filter === 'owned') return suggestion.libraryBook !== null
  return true
}
