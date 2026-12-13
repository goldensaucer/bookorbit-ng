<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Loader2, RotateCw, TriangleAlert } from '@lucide/vue'
import type { DiscoveryBook, DiscoveryBookSimilarState } from '@bookorbit/types'
import { useCanRequestBooks } from '../composables/useCanRequestBooks'
import DiscoverCoverCard from './DiscoverCoverCard.vue'

/**
 * What readers of one book also enjoyed that is not in the library. A book with nothing stored is
 * being asked about for as long as this is on screen, so that state waits unless the asking failed.
 */
withDefaults(
  defineProps<{
    books: DiscoveryBook[]
    state: DiscoveryBookSimilarState | null
    askFailed: boolean
    size?: 'md' | 'lg'
  }>(),
  { size: 'md' },
)

const emit = defineEmits<{ retry: [] }>()

const { t } = useI18n()
const canRequest = useCanRequestBooks()
const scrollEl = ref<HTMLElement | null>(null)

function scroll(direction: 'left' | 'right') {
  scrollEl.value?.scrollBy({ left: direction === 'left' ? -240 : 240, behavior: 'smooth' })
}

function handleRetry() {
  emit('retry')
}

defineExpose({ scroll })
</script>

<template>
  <div data-testid="discover-readers-shelf">
    <template v-if="books.length > 0">
      <ul ref="scrollEl" class="flex gap-6 overflow-x-auto pb-2" :aria-label="t('discover.book.listLabel')">
        <li
          v-for="(book, index) in books"
          :key="book.workId"
          class="shrink-0 animate-fade-up"
          :class="size === 'lg' ? 'w-31' : 'w-30'"
          :style="{ animationDelay: `${Math.min(index, 12) * 40}ms` }"
        >
          <DiscoverCoverCard :book="book" :can-request="canRequest" />
        </li>
      </ul>
      <p class="mt-1 text-[11px] leading-4 text-muted-foreground">{{ t('discover.book.note') }}</p>
    </template>

    <div
      v-else-if="state === 'not_fetched' && askFailed"
      class="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
    >
      <div class="flex min-w-0 items-start gap-3">
        <TriangleAlert class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        <p role="alert" class="min-w-0 text-[13px] leading-5 text-foreground" data-testid="discover-readers-failed">
          {{ t('discover.book.askFailed') }}
        </p>
      </div>
      <button
        type="button"
        class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-[13px] font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        data-testid="discover-readers-retry"
        @click="handleRetry"
      >
        <RotateCw class="size-3.5" aria-hidden="true" />
        {{ t('discover.book.retry') }}
      </button>
    </div>

    <div v-else-if="state === 'not_fetched'" data-testid="discover-readers-asking">
      <div class="flex gap-6 overflow-hidden pb-2" aria-hidden="true">
        <div v-for="i in 10" :key="i" class="shrink-0" :class="size === 'lg' ? 'w-31' : 'w-30'">
          <div class="aspect-[2/3] w-full rounded-sm bg-muted animate-shimmer" />
          <div class="mt-2 h-3 w-4/5 rounded-sm bg-muted animate-shimmer" />
          <div class="mt-1.5 h-3 w-1/2 rounded-sm bg-muted animate-shimmer" />
        </div>
      </div>
      <p role="status" class="mt-1 flex items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
        <Loader2 class="size-3 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        {{ t('discover.book.asking') }}
      </p>
    </div>

    <p v-else class="rounded-lg border border-dashed border-border px-4 py-4 text-[13px] leading-5 text-muted-foreground" role="status">
      {{ state === 'unmatched' ? t('discover.book.unmatched') : t('discover.book.nothingNew') }}
    </p>
  </div>
</template>
