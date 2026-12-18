import type { Component } from 'vue'
import { Aperture, BookHeart, BookMarked, BookmarkPlus, Compass, Headphones, ListOrdered, Shuffle, Sparkles, Tags } from '@lucide/vue'
import type { ScrollerType } from '@bookorbit/types'

export const SHELF_ICONS: Record<ScrollerType, Component> = {
  'continue-reading': BookMarked,
  'continue-listening': Headphones,
  'want-to-read': BookmarkPlus,
  'up-next-in-series': ListOrdered,
  'recently-added': Sparkles,
  random: Shuffle,
  'smart-scope': Aperture,
  suggested: Compass,
  'because-you-read': BookHeart,
  'suggested-genre': Tags,
}
