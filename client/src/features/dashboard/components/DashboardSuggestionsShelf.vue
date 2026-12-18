<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { breakpointsTailwind, useBreakpoints, useResizeObserver } from '@vueuse/core'
import { ChevronLeft, ChevronRight, RefreshCw } from '@lucide/vue'

import DiscoverCoverCard from '@/features/discover/components/DiscoverCoverCard.vue'
import { useCanRequestBooks } from '@/features/discover/composables/useCanRequestBooks'
import { useDiscoverGroupShelf, type DiscoverGroupKind } from '@/features/discover/composables/useDiscoverGroupShelf'
import { useDiscoverShelf } from '@/features/discover/composables/useDiscoverShelf'
import { formatNumber } from '@/i18n/formatters'
import { SHELF_ICONS } from '../lib/shelf-icons'
import { MIN_SHELF_ROWS, chunkIntoBands, effectiveShelfRows, shelfBookLimit } from '../lib/shelf-rows'
import { COVERS_ACROSS, TILE } from '../lib/shelf-tiles'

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
const DISCOVER_ROUTE = { name: 'discover' }

const { t } = useI18n()
const canRequest = useCanRequestBooks()
const { sm } = useBreakpoints(breakpointsTailwind)

const shelfRows = computed(() => effectiveShelfRows(props.rows ?? MIN_SHELF_ROWS, !sm.value))
const bookLimit = computed(() => shelfBookLimit(props.limit ?? DEFAULT_BOOKS_PER_ROW, shelfRows.value))
// A shelf keeps its kind for as long as it is mounted: the dashboard keys each one by its id, which never changes kind.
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
const icon = computed(() => SHELF_ICONS[props.group?.kind ?? 'suggested'])
const scrollEl = ref<HTMLElement | null>(null)
const bandsEl = ref<HTMLElement | null>(null)
const overflows = ref(false)

useResizeObserver([scrollEl, bandsEl], () => {
  const el = scrollEl.value
  if (el) overflows.value = el.scrollWidth > el.clientWidth + 1
})

onMounted(() => {
  void load()
})

function scrollByPage(direction: 1 | -1) {
  const el = scrollEl.value
  if (!el) return
  const towards = getComputedStyle(el).direction === 'rtl' ? -direction : direction
  el.scrollBy({ left: towards * el.clientWidth, behavior: 'smooth' })
}

function handleScrollBack() {
  scrollByPage(-1)
}

function handleScrollOn() {
  scrollByPage(1)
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
    class="group/scroller flex flex-col rounded-2xl border border-primary/40 bg-card/30 p-3.5 shadow-sm backdrop-blur-[1px] sm:px-4.5 sm:pb-4.5"
    data-testid="dashboard-suggestions-shelf"
  >
    <header class="mb-3.25 flex min-h-5 items-center gap-2">
      <component :is="icon" :size="16" class="shrink-0 text-primary" aria-hidden="true" />
      <h2 class="min-w-0 truncate text-[15px] leading-5 font-semibold text-foreground" :title="heading">{{ heading }}</h2>
      <span
        v-if="!loading && !failed && books.length > 0"
        class="shrink-0 rounded-full bg-muted px-2 text-xs leading-5 font-semibold tabular-nums text-foreground"
      >
        {{ count }}
      </span>
      <span class="truncate text-xs text-muted-foreground max-sm:hidden">{{ t('discover.shelf.hint') }}</span>
      <div class="ms-auto flex shrink-0 items-center gap-1 text-[13px] font-medium">
        <template v-if="overflows">
          <button
            type="button"
            :aria-label="t('common.previous')"
            class="-my-1 hidden size-7 place-items-center rounded-md text-foreground opacity-0 transition-opacity group-hover/scroller:opacity-100 hover:bg-muted focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:grid"
            @click="handleScrollBack"
          >
            <ChevronLeft :size="16" class="rtl:rotate-180" aria-hidden="true" />
          </button>
          <button
            type="button"
            :aria-label="t('common.next')"
            class="-my-1 me-1 hidden size-7 place-items-center rounded-md text-foreground opacity-0 transition-opacity group-hover/scroller:opacity-100 hover:bg-muted focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:grid"
            @click="handleScrollOn"
          >
            <ChevronRight :size="16" class="rtl:rotate-180" aria-hidden="true" />
          </button>
        </template>
        <RouterLink
          :to="DISCOVER_ROUTE"
          class="rounded-sm whitespace-nowrap text-foreground hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          :aria-label="t('discover.shelf.seeAllLabel')"
          data-testid="dashboard-suggestions-see-all"
          >{{ t('discover.shelf.seeAll') }}</RouterLink
        >
      </div>
    </header>

    <div v-if="loading" class="@container overflow-hidden">
      <span role="status" class="sr-only">{{ t('common.loading') }}</span>
      <div class="flex w-max flex-col gap-(--gap)" :class="COVERS_ACROSS" aria-hidden="true">
        <div v-for="(skeletonBand, bandIndex) in skeletonBands" :key="bandIndex" class="flex gap-(--gap)">
          <div v-for="(_, n) in skeletonBand" :key="n" class="aspect-[2/3] shrink-0 animate-pulse rounded-md bg-muted" :class="TILE" />
        </div>
      </div>
    </div>

    <div v-else-if="failed" class="flex items-center gap-2.5 text-sm text-muted-foreground" role="alert">
      <span>{{ t('dashboard.scroller.failedToLoad') }}</span>
      <button
        type="button"
        class="flex items-center gap-1.5 rounded-sm text-[13px] font-medium text-foreground hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        @click="handleRetry"
      >
        <RefreshCw :size="12" aria-hidden="true" />
        {{ t('dashboard.common.retry') }}
      </button>
    </div>

    <div v-else-if="emptyReason" class="flex flex-col items-center justify-center gap-3 py-6 text-center" data-testid="dashboard-suggestions-empty">
      <div class="flex h-11 w-11 items-center justify-center rounded-full bg-muted" aria-hidden="true">
        <component :is="icon" :size="18" class="text-muted-foreground" />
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

    <div v-else class="@container">
      <div
        ref="scrollEl"
        class="-mx-1 -mt-2.25 -mb-1.5 snap-x scroll-px-1 overflow-x-auto overscroll-x-contain px-1 pt-2.25 pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div ref="bandsEl" class="flex w-max flex-col gap-(--gap)" :class="COVERS_ACROSS" role="list" :aria-label="t('discover.shelf.listLabel')">
          <div v-for="(band, bandIndex) in bands" :key="bandIndex" data-testid="shelf-band" class="flex items-start gap-(--gap)">
            <div
              v-for="(book, index) in band"
              :key="book.workId"
              role="listitem"
              class="suggestion-cover shrink-0 snap-start"
              :class="TILE"
              :style="{ animationDelay: coverAnimationDelay(index) }"
            >
              <DiscoverCoverCard :book="book" :can-request="canRequest" />
            </div>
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
