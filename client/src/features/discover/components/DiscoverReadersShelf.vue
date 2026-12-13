<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Compass, Loader2 } from '@lucide/vue'
import type { DiscoveryBook, DiscoveryBookSimilarState } from '@bookorbit/types'
import { useCanRequestBooks } from '../composables/useCanRequestBooks'
import DiscoverCoverCard from './DiscoverCoverCard.vue'

/** What readers of one book also enjoyed that is not in the library, or the offer to ask Goodreads for it. */
withDefaults(
  defineProps<{
    books: DiscoveryBook[]
    state: DiscoveryBookSimilarState | null
    asking: boolean
    askFailed: boolean
    size?: 'md' | 'lg'
  }>(),
  { size: 'md' },
)

const emit = defineEmits<{ ask: [] }>()

const { t } = useI18n()
const canRequest = useCanRequestBooks()
const scrollEl = ref<HTMLElement | null>(null)

function scroll(direction: 'left' | 'right') {
  scrollEl.value?.scrollBy({ left: direction === 'left' ? -240 : 240, behavior: 'smooth' })
}

function handleAsk() {
  emit('ask')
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
      v-else-if="state === 'not_fetched'"
      class="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
    >
      <div class="flex min-w-0 items-start gap-3">
        <Compass class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div class="min-w-0">
          <p class="text-[13px] leading-5 text-muted-foreground">{{ t('discover.book.prompt') }}</p>
          <p v-if="askFailed" role="alert" class="mt-1 text-[13px] leading-5 text-destructive" data-testid="discover-readers-failed">
            {{ t('discover.book.askFailed') }}
          </p>
        </div>
      </div>
      <button
        type="button"
        class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium whitespace-nowrap text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-70"
        :disabled="asking"
        data-testid="discover-readers-ask"
        @click="handleAsk"
      >
        <Loader2 v-if="asking" class="size-3.5 animate-spin" aria-hidden="true" />
        {{ asking ? t('discover.book.asking') : t('discover.book.ask') }}
      </button>
    </div>

    <p v-else class="rounded-lg border border-dashed border-border px-4 py-4 text-[13px] leading-5 text-muted-foreground" role="status">
      {{ state === 'unmatched' ? t('discover.book.unmatched') : t('discover.book.nothingNew') }}
    </p>
  </div>
</template>
