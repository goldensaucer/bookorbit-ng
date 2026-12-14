<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { ISSUE_PERIOD_UNDATED, issuePeriodMonth, type IssueMonths, type IssuePeriod } from '@bookorbit/types'
import { formatDate, formatNumber } from '@/i18n/formatters'
import { issueMonthsOfYear, issueMonthYears, issuePeriodForYear, neighbouringIssuePeriods } from '../lib/issue-months'

const props = defineProps<{
  /** The title's issues counted by month over its whole run. */
  issueMonths: IssueMonths
  /** The month the page lists. */
  period: IssuePeriod | null
  /** A month is loading, so the bar waits before taking another. */
  busy?: boolean
}>()

const emit = defineEmits<{
  select: [period: IssuePeriod]
}>()

const { t } = useI18n()
const yearStrip = ref<HTMLElement | null>(null)

const years = computed(() => issueMonthYears(props.issueMonths))
const activeYear = computed(() => issuePeriodMonth(props.period)?.year ?? null)
const undatedActive = computed(() => props.period === ISSUE_PERIOD_UNDATED)
// With the undated issues in view the months of the latest year stay on show, so the way back is one press.
const shownYear = computed(() => activeYear.value ?? years.value.at(-1)?.year ?? null)
const months = computed(() =>
  shownYear.value === null
    ? []
    : issueMonthsOfYear(props.issueMonths, shownYear.value).map((cell) => {
        const name = formatDate(Date.UTC(shownYear.value!, cell.month - 1, 1), { month: 'short', timeZone: 'UTC' })
        return {
          ...cell,
          name,
          countLabel: cell.count > 0 ? formatNumber(cell.count) : '',
          label: t('series.issueMonths.monthIssues', {
            month: formatDate(Date.UTC(shownYear.value!, cell.month - 1, 1), { month: 'long', year: 'numeric', timeZone: 'UTC' }),
            count: cell.count,
          }),
        }
      }),
)
const neighbours = computed(() => neighbouringIssuePeriods(props.issueMonths, props.period))
const monthsLabel = computed(() => (shownYear.value === null ? '' : t('series.issueMonths.months', { year: shownYear.value })))

function select(period: IssuePeriod | null) {
  if (period && period !== props.period && !props.busy) emit('select', period)
}

function handleYear(year: number) {
  select(issuePeriodForYear(props.issueMonths, year, props.period))
}

function handleMonth(period: IssuePeriod) {
  select(period)
}

function selectOlder() {
  select(neighbours.value.older)
}

function selectNewer() {
  select(neighbours.value.newer)
}

function selectUndated() {
  select(ISSUE_PERIOD_UNDATED)
}

// Keeps the year in view on the strip itself without scrolling the page around it.
watch(
  activeYear,
  async (year) => {
    await nextTick()
    const container = yearStrip.value
    const button = container?.querySelector<HTMLElement>(`[data-year="${year}"]`)
    if (!container || !button) return
    const left = button.offsetLeft
    if (left < container.scrollLeft) container.scrollLeft = left
    else if (left + button.offsetWidth > container.scrollLeft + container.clientWidth) {
      container.scrollLeft = left + button.offsetWidth - container.clientWidth
    }
  },
  { immediate: true },
)
</script>

<template>
  <nav :aria-label="t('series.issueMonths.label')" class="space-y-1" data-testid="issue-month-bar">
    <div
      ref="yearStrip"
      role="group"
      :aria-label="t('series.issueMonths.years')"
      class="relative flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]"
    >
      <button
        v-for="entry in years"
        :key="entry.year"
        type="button"
        :data-year="entry.year"
        :aria-current="entry.year === activeYear ? 'true' : undefined"
        :title="t('series.detail.issueCount', { count: entry.count })"
        class="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="
          entry.year === activeYear ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
        "
        @click="handleYear(entry.year)"
      >
        {{ entry.year }}
      </button>
      <button
        v-if="issueMonths.undated > 0"
        type="button"
        data-testid="issue-month-undated"
        :aria-current="undatedActive ? 'true' : undefined"
        :title="t('series.issueMonths.undatedIssues', { count: issueMonths.undated })"
        class="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="undatedActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'"
        @click="selectUndated"
      >
        {{ t('series.issueMonths.undated') }}
      </button>
    </div>

    <div class="flex items-center gap-1">
      <button
        type="button"
        data-testid="issue-month-older"
        class="flex size-7 shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:hover:bg-transparent"
        :disabled="!neighbours.older || busy"
        :aria-label="t('series.issueMonths.older')"
        :title="t('series.issueMonths.older')"
        @click="selectOlder"
      >
        <ChevronLeft :size="14" aria-hidden="true" />
      </button>
      <div role="group" :aria-label="monthsLabel" class="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:thin]">
        <button
          v-for="cell in months"
          :key="cell.period"
          type="button"
          :data-period="cell.period"
          :disabled="cell.count === 0"
          :aria-current="cell.period === period ? 'true' : undefined"
          :aria-label="cell.label"
          :title="cell.label"
          class="flex h-7 min-w-12 flex-1 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          :class="
            cell.period === period
              ? 'bg-primary text-primary-foreground'
              : 'text-foreground hover:bg-accent hover:text-accent-foreground disabled:hover:bg-transparent'
          "
          @click="handleMonth(cell.period)"
        >
          <span>{{ cell.name }}</span>
          <span v-if="cell.countLabel" class="tabular-nums opacity-70">{{ cell.countLabel }}</span>
        </button>
      </div>
      <button
        type="button"
        data-testid="issue-month-newer"
        class="flex size-7 shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:hover:bg-transparent"
        :disabled="!neighbours.newer || busy"
        :aria-label="t('series.issueMonths.newer')"
        :title="t('series.issueMonths.newer')"
        @click="selectNewer"
      >
        <ChevronRight :size="14" aria-hidden="true" />
      </button>
    </div>
  </nav>
</template>
