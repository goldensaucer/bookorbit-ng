<script setup lang="ts">
import { computed, ref, toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { BookOpen, Check, Pencil, ScanText, X } from '@lucide/vue'
import { BULK_RUN_MAX_UNFINISHED, MAGAZINE_COVER_RUN_MAX, type MagazineIssueSuggestion } from '@bookorbit/types'
import { Button } from '@/components/ui/button'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { useCoverVersions } from '@/features/book/composables/useCoverVersions'
import { formatNumber } from '@/i18n/formatters'
import { useMagazineIssueCoverReading } from '../composables/useMagazineIssueCoverReading'
import { useMagazineIssueSuggestions } from '../composables/useMagazineIssueSuggestions'
import { acceptedIssue, isUnchangedReading, printedWords } from '../lib/issue-suggestions'
import MagazineIssueEditorDialog from './MagazineIssueEditorDialog.vue'

const props = defineProps<{
  seriesId: number | null
  libraryId: number | null
  /** The magazine's name, for the issue editor. */
  magazine: string | null
  /** The title is a newspaper, so the issue editor offers an edition. */
  newspaper?: boolean
}>()

const emit = defineEmits<{
  /** Issues were saved, so the page's listing is out of date. */
  changed: []
}>()

const STOP_REASONS = new Set(['ai-off', 'ai-budget', 'ai-provider-down'])

const { t } = useI18n()
const { coverUrl } = useCoverVersions()
const coverReading = useMagazineIssueCoverReading()
void coverReading.checkAvailable()
const suggestions = useMagazineIssueSuggestions({
  seriesId: toRef(props, 'seriesId'),
  libraryId: toRef(props, 'libraryId'),
  enabled: computed(() => props.seriesId !== null),
})
const { data, starting, startFailure, stopping, endedRun, busyIds, acceptingAll, actionFailed } = suggestions

const confirmOpen = ref(false)
const editing = ref<MagazineIssueSuggestion | null>(null)

const run = computed(() => data.value?.run ?? null)
const unread = computed(() => data.value?.unread ?? 0)
const pending = computed(() => data.value?.pending ?? 0)
/** Shown readings that gave a date or number the issue already holds; the server counts them as ones to review. */
const unchanged = computed(() => (data.value?.suggestions ?? []).filter(isUnchangedReading).length)
/** Covers that showed nothing new: no date or number, or only what the issue already holds. */
const blank = computed(() => (data.value?.blank ?? 0) + unchanged.value)
const toReview = computed(() => Math.max(0, pending.value - blank.value))
const toRead = computed(() => Math.min(unread.value, MAGAZINE_COVER_RUN_MAX))
const canStart = computed(() => coverReading.available.value && !run.value && toRead.value > 0)

const rows = computed(() =>
  (data.value?.suggestions ?? []).flatMap((suggestion) => {
    const accepted = acceptedIssue(suggestion)
    if (!accepted) return []
    const { book } = suggestion
    return [
      {
        suggestion,
        bookId: book.id,
        cover: book.hasCover ? coverUrl(book.id, 'thumbnail', book.coverVersion) : null,
        current: book.magazineIssue?.label ?? book.title ?? t('series.issueCovers.untitled'),
        suggested: accepted.label ?? t('series.issueCovers.noLabel'),
        printed: t('series.issueCovers.printed', {
          text: printedWords(suggestion.reading.printed)
            .map((text) => `"${text}"`)
            .join(', '),
        }),
        busy: busyIds.value.has(book.id) || acceptingAll.value !== null,
      },
    ]
  }),
)
const blankIds = computed(() =>
  (data.value?.suggestions ?? []).filter((suggestion) => acceptedIssue(suggestion) === null).map((suggestion) => suggestion.book.id),
)
const unlisted = computed(() => Math.max(0, toReview.value - rows.value.length))

const visible = computed(
  () => run.value !== null || pending.value > 0 || canStart.value || endedRun.value !== null || startFailure.value !== null || actionFailed.value,
)

const summary = computed(() => {
  const current = run.value
  if (current) {
    if (stopping.value) return t('series.issueCovers.stopping')
    if (current.status === 'queued') return t('series.issueCovers.waiting', { count: current.total })
    return t('series.issueCovers.reading', { done: formatNumber(current.processed), total: formatNumber(current.total) })
  }
  if (canStart.value) return t('series.issueCovers.intro', { count: unread.value })
  if (toReview.value > 0) return t('series.issueCovers.check')
  return null
})

const notice = computed((): { text: string; error: boolean } | null => {
  if (actionFailed.value) return { text: t('series.issueCovers.actionFailed'), error: true }
  if (startFailure.value) {
    const text =
      startFailure.value === 'tooMany'
        ? t('jobsArea.bulk.tooMany', { count: BULK_RUN_MAX_UNFINISHED })
        : t(`series.issueCovers.startFailed.${startFailure.value}`)
    return { text, error: true }
  }
  const ended = endedRun.value
  if (!ended) return null
  switch (ended.status) {
    case 'completed': {
      const read = t('series.issueCovers.ended.completed', { suggested: ended.suggested, total: ended.total })
      return { text: ended.failed > 0 ? `${read} ${t('series.issueCovers.ended.failedCount', { count: ended.failed })}` : read, error: false }
    }
    case 'cancelled':
      return { text: t('series.issueCovers.ended.cancelled', { done: ended.processed, total: ended.total }), error: false }
    case 'interrupted':
      return { text: t('series.issueCovers.ended.interrupted'), error: true }
    default:
      return {
        text: t(
          ended.errorCode && STOP_REASONS.has(ended.errorCode)
            ? `jobsArea.types.bulk-run.reasons.${ended.errorCode}`
            : 'series.issueCovers.ended.failed',
        ),
        error: true,
      }
  }
})

const progressPercent = computed(() => {
  const current = run.value
  return current && current.total > 0 ? Math.round((current.processed / current.total) * 100) : 0
})
const startLabel = computed(() =>
  unread.value > MAGAZINE_COVER_RUN_MAX
    ? t('series.issueCovers.startNext', { count: toRead.value })
    : t('series.issueCovers.start', { count: toRead.value }),
)
const acceptAllLabel = computed(() =>
  acceptingAll.value
    ? t('series.issueCovers.accepting', { done: acceptingAll.value.done, total: acceptingAll.value.total })
    : t('series.issueCovers.acceptAll', { count: rows.value.length }),
)

function handleAskStart() {
  confirmOpen.value = true
}

function handleCancelStart() {
  confirmOpen.value = false
}

async function handleStart() {
  confirmOpen.value = false
  await suggestions.start()
}

function handleStop() {
  void suggestions.stop()
}

async function handleAccept(suggestion: MagazineIssueSuggestion) {
  if (await suggestions.accept(suggestion)) emit('changed')
}

async function handleAcceptAll() {
  if ((await suggestions.acceptAll()) > 0) emit('changed')
}

function handleEdit(suggestion: MagazineIssueSuggestion) {
  editing.value = suggestion
}

function handleDismiss(suggestion: MagazineIssueSuggestion) {
  void suggestions.dismiss([suggestion.book.id])
}

function handleDismissBlanks() {
  void suggestions.dismiss(blankIds.value)
}

function handleEditorClose() {
  editing.value = null
}

function handleEditorSaved() {
  editing.value = null
  emit('changed')
  void suggestions.load()
}
</script>

<template>
  <section v-if="visible" class="mb-3 rounded-md border border-border bg-muted/40 px-3 py-2.5" data-testid="magazine-issue-suggestions">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="flex min-w-0 items-start gap-2">
        <ScanText :size="16" class="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div class="min-w-0" aria-live="polite">
          <p class="text-sm font-medium text-foreground">{{ t('series.issueCovers.heading') }}</p>
          <p v-if="summary" class="mt-0.5 text-xs text-muted-foreground" data-testid="issue-covers-summary">{{ summary }}</p>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <Button v-if="canStart" size="sm" variant="outline" :disabled="starting" data-testid="issue-covers-start" @click="handleAskStart">
          {{ startLabel }}
        </Button>
        <Button v-if="run?.mine && !stopping" size="sm" variant="outline" data-testid="issue-covers-stop" @click="handleStop">
          {{ t('series.issueCovers.stop') }}
        </Button>
      </div>
    </div>

    <div
      v-if="run && run.status === 'running'"
      class="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      :aria-valuenow="run.processed"
      aria-valuemin="0"
      :aria-valuemax="run.total"
      :aria-label="t('series.issueCovers.heading')"
    >
      <div class="h-full rounded-full bg-primary transition-[width] duration-300" :style="{ width: `${progressPercent}%` }" />
    </div>

    <p v-if="notice" class="mt-2 text-xs" :class="notice.error ? 'text-destructive' : 'text-muted-foreground'" data-testid="issue-covers-notice">
      {{ notice.text }}
    </p>

    <div v-if="rows.length > 0" class="mt-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs font-medium text-foreground">{{ t('series.issueCovers.toReview', { count: toReview }) }}</p>
        <Button
          size="sm"
          variant="outline"
          :disabled="acceptingAll !== null || busyIds.size > 0"
          data-testid="issue-covers-accept-all"
          @click="handleAcceptAll"
        >
          {{ acceptAllLabel }}
        </Button>
      </div>
      <ul class="mt-2 divide-y divide-border rounded-md border border-border bg-background" data-testid="issue-covers-list">
        <li v-for="row in rows" :key="row.bookId" class="flex items-center gap-3 px-2.5 py-2" data-testid="issue-covers-row">
          <img
            v-if="row.cover"
            :src="row.cover"
            alt=""
            loading="lazy"
            class="h-14 w-10 shrink-0 rounded-sm border border-border bg-muted object-cover"
          />
          <div v-else class="flex h-14 w-10 shrink-0 items-center justify-center rounded-sm border border-border bg-muted" aria-hidden="true">
            <BookOpen :size="14" class="text-muted-foreground" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm text-foreground">
              <span class="text-muted-foreground">{{ row.current }}</span>
              <span class="px-1 text-muted-foreground" aria-hidden="true">&rarr;</span>
              <span class="font-medium" data-testid="issue-covers-suggested">{{ row.suggested }}</span>
            </p>
            <p class="truncate text-xs text-muted-foreground">{{ row.printed }}</p>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <Button
              size="icon-sm"
              variant="ghost"
              :disabled="row.busy"
              :title="t('series.issueCovers.accept')"
              :aria-label="t('series.issueCovers.acceptFor', { issue: row.current })"
              data-testid="issue-covers-accept"
              @click="handleAccept(row.suggestion)"
            >
              <Check />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              :disabled="row.busy"
              :title="t('series.issueCovers.edit')"
              :aria-label="t('series.issueCovers.editFor', { issue: row.current })"
              data-testid="issue-covers-edit"
              @click="handleEdit(row.suggestion)"
            >
              <Pencil />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              :disabled="row.busy"
              :title="t('series.issueCovers.dismiss')"
              :aria-label="t('series.issueCovers.dismissFor', { issue: row.current })"
              data-testid="issue-covers-dismiss"
              @click="handleDismiss(row.suggestion)"
            >
              <X />
            </Button>
          </div>
        </li>
      </ul>
      <p v-if="unlisted > 0" class="mt-1.5 text-xs text-muted-foreground">{{ t('series.issueCovers.more', { count: unlisted }) }}</p>
    </div>

    <div
      v-if="blankIds.length > 0"
      class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
      data-testid="issue-covers-blank"
    >
      <span>{{ t('series.issueCovers.nothing', { count: blank }) }}</span>
      <button
        type="button"
        class="underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
        :disabled="acceptingAll !== null || busyIds.size > 0"
        data-testid="issue-covers-dismiss-blank"
        @click="handleDismissBlanks"
      >
        {{ t('series.issueCovers.dismissNothing') }}
      </button>
    </div>

    <ConfirmDialog
      :open="confirmOpen"
      :title="t('series.issueCovers.confirmTitle', { count: toRead })"
      :description="t('series.issueCovers.confirmBody', { count: toRead })"
      :confirm-label="t('series.issueCovers.confirm')"
      :cancel-label="t('series.issueCovers.notNow')"
      :destructive="false"
      @confirm="handleStart"
      @cancel="handleCancelStart"
    />
    <MagazineIssueEditorDialog
      v-if="editing"
      :open="editing !== null"
      :book-id="editing.book.id"
      :magazine="magazine"
      :issue="editing.book.magazineIssue ?? null"
      :fallback-year="editing.book.publishedYear"
      :reading="editing.reading"
      :newspaper="newspaper"
      @close="handleEditorClose"
      @saved="handleEditorSaved"
    />
  </section>
</template>
