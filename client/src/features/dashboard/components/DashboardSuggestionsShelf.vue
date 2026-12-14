<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'
import { ArrowRight, ChevronLeft, ChevronRight, Compass, RefreshCw } from '@lucide/vue'

import DiscoverCoverCard from '@/features/discover/components/DiscoverCoverCard.vue'
import { useCanRequestBooks } from '@/features/discover/composables/useCanRequestBooks'
import { useDiscoverGroupShelf, type DiscoverGroupKind } from '@/features/discover/composables/useDiscoverGroupShelf'
import { useDiscoverShelf } from '@/features/discover/composables/useDiscoverShelf'
import { formatNumber } from '@/i18n/formatters'
import { MIN_SHELF_ROWS, chunkIntoBands, effectiveShelfRows, shelfBookLimit } from '../lib/shelf-rows'

/**
 * A dashboard shelf of Discover suggestions the reader does not have. Unlike the other shelves it
 * holds no library books. With `group` it is about one finished book or one genre: the one in that
 * place among the shelves of its kind, which also names it.
 */
const props = defineProps<{
  title: string
  limit?: number
  rows?: number
  group?: { kind: DiscoverGroupKind; position: number }
}>()

const DEFAULT_BOOKS_PER_ROW = 20
const SKELETONS_PER_BAND = 8
const SCROLL_STEP = 560
const DISCOVER_ROUTE = { name: 'discover' }

const { t } = useI18n()
const canRequest = useCanRequestBooks()
const { sm } = useBreakpoints(breakpointsTailwind)

const shelfRows = computed(() => effectiveShelfRows(props.rows ?? MIN_SHELF_ROWS, !sm.value))
const bookLimit = computed(() => shelfBookLimit(props.limit ?? DEFAULT_BOOKS_PER_ROW, shelfRows.value))
// A shelf keeps its kind for as long as it is mounted: the dashboard keys each one by its type.
const groupShelf = props.group ? useDiscoverGroupShelf(props.group.kind, () => props.group?.position ?? 0, bookLimit) : null
const { books, emptyReason, loading, failed, load } = groupShelf ?? useDiscoverShelf(bookLimit)

const heading = computed(() => {
  const subject = groupShelf?.subject.value
  if (!subject) return props.title
  return props.group?.kind === 'because-you-read'
    ? t('discover.shelf.becauseYouRead', { title: subject })
    : t('discover.shelf.suggestedGenre', { genre: subject })
})

const emptyMessage = computed(() => {
  const reason = emptyReason.value
  if (!reason) return ''
  if (reason !== 'noGroup') return t(`discover.shelf.empty.${reason}`)
  return props.group?.kind === 'because-you-read' ? t('discover.shelf.empty.noBook') : t('discover.shelf.empty.noGenre')
})

const bands = computed(() => chunkIntoBands(books.value, shelfRows.value))
const skeletonBands = computed(() => Array.from({ length: shelfRows.value }, () => Array.from({ length: SKELETONS_PER_BAND })))
const count = computed(() => formatNumber(books.value.length))
const scrollEl = ref<HTMLElement | null>(null)

onMounted(() => {
  void load()
})

function handleScrollBack() {
  scrollEl.value?.scrollBy({ left: -SCROLL_STEP, behavior: 'smooth' })
}

function handleScrollOn() {
  scrollEl.value?.scrollBy({ left: SCROLL_STEP, behavior: 'smooth' })
}

function handleRetry() {
  void load()
}

function coverAnimationDelay(index: number): string {
  return `${Math.min(index, 12) * 35}ms`
}
</script>

<template>
  <section
    class="group/scroller overflow-hidden rounded-2xl border border-primary/40 bg-card/30 shadow-sm backdrop-blur-[1px]"
    data-testid="dashboard-suggestions-shelf"
  >
    <div class="mb-2 flex items-center justify-between gap-3 px-5 pt-4">
      <div class="flex min-w-0 items-center gap-2.5">
        <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-muted/50">
          <Compass :size="14" class="text-foreground" aria-hidden="true" />
        </div>
        <h2 class="min-w-0 text-[15px] font-bold tracking-tight max-sm:line-clamp-2 max-sm:leading-tight sm:truncate" :title="heading">
          {{ heading }}
        </h2>
        <span
          v-if="!loading && !failed && books.length > 0"
          class="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-bold tabular-nums text-foreground"
        >
          {{ count }}
        </span>
        <span class="truncate text-xs text-muted-foreground max-sm:hidden">{{ t('discover.shelf.hint') }}</span>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <div
          v-if="books.length > 0"
          class="flex items-center gap-0.5 opacity-0 transition-opacity duration-200 group-hover/scroller:opacity-100 max-sm:hidden"
        >
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            :aria-label="t('common.previous')"
            @click="handleScrollBack"
          >
            <ChevronLeft :size="16" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            :aria-label="t('common.next')"
            @click="handleScrollOn"
          >
            <ChevronRight :size="16" aria-hidden="true" />
          </button>
        </div>
        <RouterLink
          :to="DISCOVER_ROUTE"
          class="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap text-primary transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          :aria-label="t('discover.shelf.seeAllLabel')"
          data-testid="dashboard-suggestions-see-all"
        >
          {{ t('discover.shelf.seeAll') }}<ArrowRight :size="12" class="rtl:rotate-180" aria-hidden="true" />
        </RouterLink>
      </div>
    </div>

    <div v-if="loading" class="flex flex-col gap-5 overflow-hidden px-5 pb-5">
      <div v-for="(skeletonBand, bandIndex) in skeletonBands" :key="bandIndex" class="flex gap-5">
        <div v-for="(_, n) in skeletonBand" :key="n" class="w-[120px] shrink-0">
          <div class="w-full animate-pulse rounded-lg bg-muted" style="aspect-ratio: 2/3" />
        </div>
      </div>
    </div>

    <div v-else-if="failed" class="flex items-center gap-2.5 px-5 pt-1 pb-4 text-sm text-muted-foreground" role="alert">
      <span>{{ t('dashboard.scroller.failedToLoad') }}</span>
      <button type="button" class="flex items-center gap-1.5 text-xs text-primary hover:underline" @click="handleRetry">
        <RefreshCw :size="12" aria-hidden="true" />
        {{ t('dashboard.common.retry') }}
      </button>
    </div>

    <div
      v-else-if="emptyReason"
      class="flex animate-fade-up flex-col items-center justify-center gap-3 px-5 py-10 text-center"
      data-testid="dashboard-suggestions-empty"
    >
      <div class="flex h-12 w-12 animate-scale-in items-center justify-center rounded-full bg-muted">
        <Compass :size="20" class="text-muted-foreground" aria-hidden="true" />
      </div>
      <p class="max-w-md text-sm text-muted-foreground">{{ emptyMessage }}</p>
      <RouterLink
        v-if="emptyReason === 'notLookedUp'"
        :to="DISCOVER_ROUTE"
        class="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {{ t('discover.shelf.openDiscover') }}
      </RouterLink>
    </div>

    <div v-else ref="scrollEl" class="overflow-x-auto px-5 pt-1 pb-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div class="flex w-max flex-col gap-5" role="list" :aria-label="t('discover.shelf.listLabel')">
        <div v-for="(band, bandIndex) in bands" :key="bandIndex" data-testid="shelf-band" class="flex items-start gap-5">
          <div
            v-for="(book, index) in band"
            :key="book.workId"
            role="listitem"
            class="suggestion-cover w-[120px] shrink-0"
            :style="{ animationDelay: coverAnimationDelay(index) }"
          >
            <DiscoverCoverCard :book="book" :can-request="canRequest" />
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.suggestion-cover {
  animation: suggestionFadeUp 0.35s ease both;
}

@keyframes suggestionFadeUp {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .suggestion-cover {
    animation: none;
  }
}
</style>
