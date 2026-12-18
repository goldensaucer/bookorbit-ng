import type { ScrollerConfig, ScrollerType } from '@bookorbit/types'
import type { DiscoverGroupKind } from '@/features/discover/composables/useDiscoverGroupShelf'

/** How one dashboard shelf of Discover suggestions is filled. Without `group` it shows the reader's suggestions as a whole. */
export interface DiscoverShelfPlace {
  group?: { kind: DiscoverGroupKind; position: number }
}

/** A page can hold several shelves about a finished book or a genre: each takes the next one of its kind. */
export function isRepeatableShelf(type: ScrollerType): boolean {
  return type === 'because-you-read' || type === 'suggested-genre'
}

/**
 * The shelves that show Discover suggestions, by scroller id. A shelf about one finished book or
 * one genre takes the next group of its kind in the order the shelves stand, so two shelves of a
 * kind never show the same book or genre.
 */
export function discoverShelvesOf(scrollers: readonly ScrollerConfig[]): Map<string, DiscoverShelfPlace> {
  const places = new Map<string, DiscoverShelfPlace>()
  const taken = new Map<DiscoverGroupKind, number>()
  for (const scroller of scrollers) {
    if (scroller.type === 'suggested') {
      places.set(scroller.id, {})
    } else if (scroller.type === 'because-you-read' || scroller.type === 'suggested-genre') {
      const position = taken.get(scroller.type) ?? 0
      taken.set(scroller.type, position + 1)
      places.set(scroller.id, { group: { kind: scroller.type, position } })
    }
  }
  return places
}
