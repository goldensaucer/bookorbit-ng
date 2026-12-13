<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { BookPlus, ExternalLink, Star } from '@lucide/vue'
import type { DiscoveryBook } from '@bookorbit/types'
import { formatNumber } from '@/i18n/formatters'
import { goodreadsUrl, requestRoute } from '../lib/discover-links'

/** A book that is not in the library, as a cover on a shelf. The cover opens it on Goodreads. */
const props = defineProps<{
  book: DiscoveryBook
  canRequest: boolean
}>()

const { t } = useI18n()
const coverFailed = ref(false)

const showCover = computed(() => props.book.coverUrl !== null && !coverFailed.value)
const ratingLabel = computed(() =>
  props.book.rating === null ? null : formatNumber(props.book.rating, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
)

watch(
  () => props.book.coverUrl,
  () => {
    coverFailed.value = false
  },
)

function handleCoverError() {
  coverFailed.value = true
}
</script>

<template>
  <div class="flex min-w-0 flex-col text-left" data-testid="discover-cover-card">
    <a
      :href="goodreadsUrl(book)"
      target="_blank"
      rel="noopener noreferrer"
      class="group/cover relative block aspect-[2/3] w-full overflow-hidden rounded-sm border border-border bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      :aria-label="t('discover.card.onGoodreads', { title: book.title })"
    >
      <img
        v-if="showCover"
        :src="book.coverUrl ?? undefined"
        alt=""
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        class="size-full object-cover transition-transform duration-150 group-hover/cover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover/cover:scale-100"
        @error="handleCoverError"
      />
      <span v-else class="grid size-full place-items-center px-2 text-center text-[11px] leading-4 font-semibold text-muted-foreground">
        {{ book.title }}
      </span>
      <span
        class="pointer-events-none absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-background/85 text-foreground opacity-0 transition-opacity group-hover/cover:opacity-100 group-focus-visible/cover:opacity-100"
        aria-hidden="true"
      >
        <ExternalLink class="size-3" />
      </span>
    </a>
    <p class="mt-2 line-clamp-2 text-xs leading-4 font-medium text-foreground" :title="book.title">{{ book.title }}</p>
    <p v-if="book.author" class="truncate text-[11px] leading-4 text-muted-foreground">{{ book.author }}</p>
    <p v-if="ratingLabel" class="mt-0.5 flex items-center gap-1 text-[11px] leading-4 text-muted-foreground">
      <Star class="size-2.5 fill-current text-star-highlight" aria-hidden="true" />
      <span class="sr-only">{{ t('discover.card.ratingLabel') }}</span>
      {{ ratingLabel }}
    </p>
    <RouterLink
      v-if="canRequest"
      :to="requestRoute(book)"
      class="mt-1 inline-flex items-center gap-1 self-start text-[11px] leading-4 font-medium text-primary underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
      data-testid="discover-cover-request"
    >
      <BookPlus class="size-3" aria-hidden="true" />{{ t('discover.card.request') }}
    </RouterLink>
  </div>
</template>
