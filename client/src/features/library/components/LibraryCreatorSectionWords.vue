<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Plus, X } from '@lucide/vue'
import { MAGAZINE_ISSUE_EDITION_MAX_LENGTH, NEWSPAPER_SECTION_WORDS_MAX, normalizeNewspaperSectionWords } from '@bookorbit/types'
import LibraryCreatorCard from './LibraryCreatorCard.vue'

const props = defineProps<{
  words: string[]
}>()

const emit = defineEmits<{
  'update:words': [value: string[]]
}>()

const { t } = useI18n()

const draft = ref('')
const full = computed(() => props.words.length >= NEWSPAPER_SECTION_WORDS_MAX)
const addable = computed(() => !full.value && normalizeNewspaperSectionWords([draft.value]).length > 0)

function add() {
  if (!addable.value) return
  const next = normalizeNewspaperSectionWords([...props.words, draft.value])
  draft.value = ''
  if (next.length > props.words.length) emit('update:words', next)
}

function remove(word: string) {
  emit(
    'update:words',
    props.words.filter((candidate) => candidate !== word),
  )
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter') return
  event.preventDefault()
  add()
}
</script>

<template>
  <LibraryCreatorCard :label="t('library.creator.scanner.sections.title')">
    <template #meta>{{
      words.length ? t('library.creator.scanner.sections.count', { count: words.length }) : t('library.creator.optional')
    }}</template>
    <div class="flex flex-wrap items-center gap-1.5 rounded-lg border border-input bg-background p-1.5 focus-within:ring-2 focus-within:ring-ring">
      <span
        v-for="word in words"
        :key="word"
        class="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-card py-0.5 pe-1 ps-2 text-xs text-foreground"
        data-testid="section-word"
      >
        <span class="truncate" dir="auto">{{ word }}</span>
        <button
          type="button"
          class="flex size-4.5 shrink-0 items-center justify-center rounded-xs text-foreground hover:bg-muted hover:text-destructive"
          :aria-label="t('library.creator.scanner.sections.remove', { word })"
          @click="remove(word)"
        >
          <X :size="11" aria-hidden="true" />
        </button>
      </span>
      <label for="section-word-input" class="sr-only">{{ t('library.creator.scanner.sections.inputLabel') }}</label>
      <input
        id="section-word-input"
        v-model="draft"
        type="text"
        dir="auto"
        class="h-7 min-w-40 flex-1 bg-transparent px-1.5 text-[12.5px] text-foreground placeholder:text-muted-foreground focus:outline-none"
        :placeholder="words.length ? t('library.creator.scanner.sections.placeholderMore') : t('library.creator.scanner.sections.placeholder')"
        :maxlength="MAGAZINE_ISSUE_EDITION_MAX_LENGTH"
        :disabled="full"
        aria-describedby="section-word-hint"
        @keydown="onKeydown"
      />
      <button
        type="button"
        class="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
        :disabled="!addable"
        @click="add"
      >
        <Plus :size="12" aria-hidden="true" />
        {{ t('library.creator.scanner.sections.add') }}
      </button>
    </div>
    <p id="section-word-hint" class="mt-1.5 text-xs text-muted-foreground">
      {{ full ? t('library.creator.scanner.sections.full') : t('library.creator.scanner.sections.hint') }}
    </p>
  </LibraryCreatorCard>
</template>
