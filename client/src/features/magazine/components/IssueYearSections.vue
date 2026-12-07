<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BookCard, IssueYearRun } from '@bookorbit/types'
import VirtualBookGrid from '@/features/book/components/VirtualBookGrid.vue'
import { issueYearSections, issueYearSectionsFromRuns } from '../lib/issue-years'

// Every other prop and listener goes to each year's grid, so this stands in for one VirtualBookGrid.
defineOptions({ inheritAttrs: false })

const props = defineProps<{
  books: BookCard[]
  coverSize: number
  gridGap: number
  /** Year runs over the whole listing, when the server sent them; `books` must be its loaded start. */
  runs?: IssueYearRun[] | null
}>()

const { t } = useI18n()

const sections = computed(() => {
  const runs = props.runs?.length ? props.runs : null
  const fullCounts = new Map(runs?.map((run) => [run.start, run.count]))
  return (runs ? issueYearSectionsFromRuns(props.books, runs) : issueYearSections(props.books)).map((section) => ({
    ...section,
    label: section.year === null ? t('series.detail.undatedIssues') : String(section.year),
    countLabel: t('series.detail.issueCount', { count: fullCounts.get(section.start) ?? section.books.length }),
  }))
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
      <div class="flex items-baseline gap-2">
        <h4 class="text-sm font-semibold tabular-nums text-foreground">{{ section.label }}</h4>
        <span class="text-xs text-muted-foreground" data-testid="issue-year-count">{{ section.countLabel }}</span>
      </div>
      <VirtualBookGrid v-bind="$attrs" :books="section.books" :cover-size="coverSize" :grid-gap="gridGap" />
    </section>
  </div>
</template>
