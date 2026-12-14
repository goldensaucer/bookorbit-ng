<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { CircleHelp } from '@lucide/vue'
import type { MagazineIssueGaps } from '@bookorbit/types'
import { formatNumber } from '@/i18n/formatters'
import type { MagazineIssueGapsState } from '../composables/useMagazineIssueGaps'
import { issueGapLabel } from '../lib/issue-gaps'

const props = defineProps<{
  gaps: MagazineIssueGaps | null
  state: MagazineIssueGapsState
  /** The title is a newspaper, whose gaps come from the weekdays it appears on. */
  newspaper?: boolean
}>()

/** Stretches shown before "Show all", so a gappy run does not push its issues off the screen. */
const PREVIEW_STRETCHES = 12

const { t } = useI18n()
const expanded = ref(false)
const hedge = computed(() => t(props.newspaper ? 'series.issueGaps.hedgeNewspaper' : 'series.issueGaps.hedge'))

const stretches = computed(() =>
  (props.gaps?.gaps ?? []).map((gap, index) => ({
    key: index,
    label: issueGapLabel(t, gap),
    count: gap.count > 1 ? formatNumber(gap.count) : null,
  })),
)
const shownStretches = computed(() => (expanded.value ? stretches.value : stretches.value.slice(0, PREVIEW_STRETCHES)))
const canExpand = computed(() => stretches.value.length > PREVIEW_STRETCHES)
// The server lists a limited number of stretches but counts every one.
const unlistedCount = computed(() => {
  const listed = (props.gaps?.gaps ?? []).reduce((sum, gap) => sum + gap.count, 0)
  return Math.max(0, (props.gaps?.count ?? 0) - listed)
})
const message = computed(() => {
  if (props.state === 'loading') return t('series.issueGaps.loading')
  if (props.state === 'failed') return t('series.issueGaps.failed')
  if (!props.gaps) return t('series.issueGaps.noRhythm')
  if (props.gaps.count === 0) return t('series.issueGaps.none')
  return null
})

function handleToggleExpanded() {
  expanded.value = !expanded.value
}
</script>

<template>
  <section
    v-if="state !== 'idle'"
    class="mb-3 rounded-md border border-border bg-muted/40 px-3 py-2.5"
    aria-live="polite"
    data-testid="magazine-issue-gaps"
  >
    <p v-if="message" class="text-xs" :class="state === 'failed' ? 'text-destructive' : 'text-muted-foreground'">{{ message }}</p>
    <template v-else-if="gaps">
      <div class="flex items-start gap-2">
        <CircleHelp :size="16" class="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div class="min-w-0">
          <p class="text-sm font-medium text-foreground">{{ t('series.issueGaps.heading', { count: gaps.count }) }}</p>
          <p class="mt-0.5 text-xs text-muted-foreground">{{ hedge }}</p>
        </div>
      </div>
      <ul class="mt-2 flex flex-wrap gap-1.5" data-testid="magazine-issue-gap-list">
        <li
          v-for="stretch in shownStretches"
          :key="stretch.key"
          class="rounded border border-border bg-background px-2 py-0.5 text-xs text-foreground"
        >
          {{ stretch.label }}<span v-if="stretch.count" class="text-muted-foreground"> · {{ stretch.count }}</span>
        </li>
      </ul>
      <div v-if="canExpand || unlistedCount > 0" class="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <button
          v-if="canExpand"
          type="button"
          class="underline-offset-2 hover:text-foreground hover:underline"
          data-testid="magazine-issue-gaps-expand"
          @click="handleToggleExpanded"
        >
          {{ expanded ? t('series.issueGaps.showFewer') : t('series.issueGaps.showAll') }}
        </button>
        <span v-if="unlistedCount > 0">{{ t('series.issueGaps.more', { count: unlistedCount }) }}</span>
      </div>
    </template>
  </section>
</template>
