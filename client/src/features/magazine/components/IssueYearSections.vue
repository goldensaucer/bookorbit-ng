<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BookCard, IssueYearRun, MagazineIssueGap } from '@bookorbit/types'
import VirtualBookGrid from '@/features/book/components/VirtualBookGrid.vue'
import { issueGapLabel, issueGapsByYear } from '../lib/issue-gaps'
import { issueYearSections, issueYearSectionsFromRuns } from '../lib/issue-years'

// Every other prop and listener goes to each year's grid, so this stands in for one VirtualBookGrid.
defineOptions({ inheritAttrs: false })

const props = defineProps<{
  books: BookCard[]
  coverSize: number
  gridGap: number
  /** Year runs over the whole listing, when the server sent them; `books` must be its loaded start. */
  runs?: IssueYearRun[] | null
  /** Issues that may be missing, when the page shows them; each year heading notes its own. */
  gaps?: readonly MagazineIssueGap[] | null
}>()

const { t } = useI18n()

// A newspaper's section or pull-out carries its edition and stays beside the paper of its day.
function isExtra(book: BookCard): boolean {
  const issue = book.magazineIssue
  return issue?.kind != null && issue.kind !== 'regular' && !issue.issueEdition
}

const sections = computed(() => {
  const runs = props.runs?.length ? props.runs : null
  const fullCounts = new Map(runs?.map((run) => [run.start, run.count]))
  const gapsByYear = issueGapsByYear(props.gaps)
  return (runs ? issueYearSectionsFromRuns(props.books, runs) : issueYearSections(props.books)).map((section) => {
    const gaps = section.year === null ? [] : (gapsByYear.get(section.year) ?? [])
    const missing = gaps.reduce((sum, gap) => sum + gap.count, 0)
    return {
      ...section,
      issues: section.books.filter((book) => !isExtra(book)),
      extras: section.books.filter(isExtra),
      label: section.year === null ? t('series.detail.undatedIssues') : String(section.year),
      countLabel: t('series.detail.issueCount', { count: fullCounts.get(section.start) ?? section.books.length }),
      missingLabel: missing > 0 ? t('series.issueGaps.yearCount', { count: missing }) : null,
      missingTitle: gaps.map((gap) => issueGapLabel(t, gap)).join(', '),
    }
  })
})
const hasYears = computed(() => sections.value.some((section) => section.year !== null))
</script>

<template>
  <VirtualBookGrid v-if="!hasYears" v-bind="$attrs" :books="books" :cover-size="coverSize" :grid-gap="gridGap" />
  <div v-else class="space-y-6">
    <section
      v-for="section in sections"
      :key="section.key"
      class="space-y-3"
      :data-issue-year="section.year ?? 'undated'"
      data-testid="issue-year-section"
    >
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h4 class="text-sm font-semibold tabular-nums text-foreground">{{ section.label }}</h4>
        <span class="text-xs text-muted-foreground" data-testid="issue-year-count">{{ section.countLabel }}</span>
        <span
          v-if="section.missingLabel"
          class="rounded border border-dashed border-border px-1.5 text-xs text-muted-foreground"
          :title="section.missingTitle"
          data-testid="issue-year-missing"
        >
          {{ section.missingLabel }}
        </span>
      </div>
      <VirtualBookGrid v-if="section.issues.length > 0" v-bind="$attrs" :books="section.issues" :cover-size="coverSize" :grid-gap="gridGap" />
      <div v-if="section.extras.length > 0" class="space-y-2" data-testid="issue-year-extras">
        <h5 class="text-xs font-medium text-muted-foreground">{{ t('series.detail.issueExtras') }}</h5>
        <VirtualBookGrid v-bind="$attrs" :books="section.extras" :cover-size="coverSize" :grid-gap="gridGap" />
      </div>
    </section>
  </div>
</template>
