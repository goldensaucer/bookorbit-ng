<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { BookOpen, BookPlus, Bookmark, Check, ExternalLink, Star, X } from '@lucide/vue'
import type { DiscoverySuggestion } from '@bookorbit/types'
import { formatCompactNumber, formatListParts, formatNumber } from '@/i18n/formatters'
import { goodreadsUrl, hardcoverSearchUrl, requestRoute } from '../lib/discover-links'

const props = defineProps<{
  suggestion: DiscoverySuggestion
  canRequest: boolean
}>()

const emit = defineEmits<{ dismiss: [suggestion: DiscoverySuggestion] }>()

const { t } = useI18n()
const coverFailed = ref(false)

const showCover = computed(() => props.suggestion.coverUrl !== null && !coverFailed.value)
const libraryRoute = computed(() =>
  props.suggestion.libraryBook ? { name: 'book-detail', params: { bookId: props.suggestion.libraryBook.id } } : null,
)

const facts = computed(() => {
  const { ratingsCount, pageCount } = props.suggestion
  const parts: string[] = []
  if (ratingsCount !== null && ratingsCount > 0) {
    parts.push(t('discover.card.ratings', { count: ratingsCount, formatted: formatCompactNumber(ratingsCount) }))
  }
  if (pageCount !== null && pageCount > 0) parts.push(t('discover.card.pages', { count: pageCount }))
  return parts
})

const ratingLabel = computed(() =>
  props.suggestion.rating === null ? null : formatNumber(props.suggestion.rating, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
)

/** The finished books behind the suggestion as a sentence list, each one that is still in the library a link to it. */
const becauseParts = computed(() => {
  const seeds = props.suggestion.becauseOf
  const names = seeds.map((seed) => seed.title)
  const more = props.suggestion.becauseOfCount - seeds.length
  if (more > 0) names.push(t('discover.card.moreBooks', { count: more }))
  let element = 0
  return formatListParts(names).map((part) => {
    const seed = part.type === 'element' ? seeds[element++] : undefined
    return { text: part.value, isBook: seed !== undefined, bookId: seed?.bookId ?? null }
  })
})

function handleCoverError() {
  coverFailed.value = true
}

function handleDismiss() {
  emit('dismiss', props.suggestion)
}
</script>

<template>
  <article class="flex min-w-0 gap-3.5 rounded-xl border border-border bg-card p-3.5" data-testid="discover-card">
    <component
      :is="libraryRoute ? RouterLink : 'a'"
      v-bind="libraryRoute ? { to: libraryRoute } : { href: goodreadsUrl(suggestion), target: '_blank', rel: 'noopener noreferrer' }"
      class="relative block aspect-[2/3] w-24 shrink-0 self-start overflow-hidden rounded-md border border-border bg-muted sm:w-28"
      :aria-label="libraryRoute ? t('discover.card.open', { title: suggestion.title }) : t('discover.card.onGoodreads', { title: suggestion.title })"
    >
      <img
        v-if="showCover"
        :src="suggestion.coverUrl ?? undefined"
        alt=""
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        class="size-full object-cover"
        @error="handleCoverError"
      />
      <span v-else class="grid size-full place-items-center px-2 text-center text-[11px] leading-4 font-semibold text-muted-foreground">
        {{ suggestion.title }}
      </span>
    </component>

    <div class="flex min-w-0 flex-1 flex-col">
      <div class="flex items-start gap-2">
        <div class="min-w-0 flex-1">
          <h3 class="line-clamp-2 text-[15px] leading-5 font-semibold text-foreground">{{ suggestion.title }}</h3>
          <p v-if="suggestion.author" class="mt-0.5 truncate text-[13px] text-muted-foreground">{{ suggestion.author }}</p>
        </div>
        <button
          type="button"
          class="-me-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          :aria-label="t('discover.card.dismiss', { title: suggestion.title })"
          :title="t('discover.card.dismissShort')"
          data-testid="discover-dismiss"
          @click="handleDismiss"
        >
          <X class="size-4" aria-hidden="true" />
        </button>
      </div>

      <p v-if="ratingLabel || facts.length" class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
        <span v-if="ratingLabel" class="flex items-center gap-1 font-semibold text-foreground">
          <Star class="size-3 fill-current text-star-highlight" aria-hidden="true" />
          <span class="sr-only">{{ t('discover.card.ratingLabel') }}</span>
          {{ ratingLabel }}
        </span>
        <span v-for="fact in facts" :key="fact">{{ fact }}</span>
      </p>

      <p v-if="suggestion.description" class="mt-2 line-clamp-3 text-[13px] leading-5 text-muted-foreground">{{ suggestion.description }}</p>

      <i18n-t
        v-if="becauseParts.length"
        keypath="discover.card.because"
        tag="p"
        scope="global"
        class="mt-2 text-xs leading-5 text-muted-foreground"
        data-testid="discover-because"
      >
        <template #books>
          <template v-for="(part, index) in becauseParts" :key="index">
            <RouterLink
              v-if="part.bookId !== null"
              :to="{ name: 'book-detail', params: { bookId: part.bookId } }"
              class="font-medium text-foreground underline-offset-2 hover:underline"
            >
              {{ part.text }}
            </RouterLink>
            <span v-else-if="part.isBook" class="font-medium text-foreground">{{ part.text }}</span>
            <template v-else>{{ part.text }}</template>
          </template>
        </template>
      </i18n-t>

      <div v-if="suggestion.libraryBook || suggestion.onHardcoverWantToRead" class="mt-2 flex flex-wrap gap-1.5">
        <span
          v-if="suggestion.libraryBook"
          class="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary"
          data-testid="discover-owned"
        >
          <Check class="size-3" aria-hidden="true" />{{ t('discover.card.inLibrary') }}
        </span>
        <span
          v-if="suggestion.onHardcoverWantToRead"
          class="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold text-foreground"
        >
          <Bookmark class="size-3" aria-hidden="true" />{{ t('discover.card.wantToRead') }}
        </span>
      </div>

      <div class="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-3 text-[13px]">
        <RouterLink
          v-if="libraryRoute"
          :to="libraryRoute"
          class="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <BookOpen class="size-3.5" aria-hidden="true" />{{ t('discover.card.openBook') }}
        </RouterLink>
        <RouterLink
          v-else-if="canRequest"
          :to="requestRoute(suggestion)"
          class="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          data-testid="discover-request"
        >
          <BookPlus class="size-3.5" aria-hidden="true" />{{ t('discover.card.request') }}
        </RouterLink>
        <a
          :href="goodreadsUrl(suggestion)"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {{ t('discover.card.goodreads') }}<ExternalLink class="size-3" aria-hidden="true" />
        </a>
        <a
          :href="hardcoverSearchUrl(suggestion)"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {{ t('discover.card.hardcover') }}<ExternalLink class="size-3" aria-hidden="true" />
        </a>
      </div>
    </div>
  </article>
</template>
