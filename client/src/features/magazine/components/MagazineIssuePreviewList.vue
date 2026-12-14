<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Loader2, TriangleAlert } from '@lucide/vue'
import type { MagazineIssuePreviewSample } from '@bookorbit/types'

const props = defineProps<{
  samples: MagazineIssuePreviewSample[]
  loading: boolean
  failed: boolean
  /** The files are a newspaper library's, so a missing name is a missing newspaper name. */
  newspapers?: boolean
}>()

const { t } = useI18n()

const unnamedLabel = computed(() =>
  t(props.newspapers ? 'library.creator.folders.magazinePreview.unnamedNewspaper' : 'library.creator.folders.magazinePreview.unnamed'),
)

const rows = computed(() =>
  props.samples.map((sample) => ({
    key: `${sample.folder}\n${sample.relativePath}`,
    path: sample.relativePath,
    magazine: sample.issue.magazineName ?? unnamedLabel.value,
    label: sample.issue.label,
    kind: sample.issue.kind === 'regular' ? null : t(`book.detail.details.issueKinds.${sample.issue.kind}`),
  })),
)
</script>

<template>
  <div data-testid="magazine-issue-preview">
    <div v-if="loading && rows.length === 0" class="flex items-center gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
      <Loader2 :size="13" class="motion-safe:animate-spin" aria-hidden="true" />
      {{ t('library.creator.folders.magazinePreview.reading') }}
    </div>
    <p v-else-if="failed" class="border-t border-border px-4 py-3 text-xs text-destructive" role="alert">
      {{ t('library.creator.folders.magazinePreview.failed') }}
    </p>
    <p v-else-if="rows.length === 0" class="border-t border-border px-4 py-3 text-xs text-muted-foreground">
      {{ t('library.creator.folders.magazinePreview.empty') }}
    </p>
    <ul v-else class="divide-y divide-border border-t border-border" :aria-busy="loading ? 'true' : undefined">
      <li v-for="row in rows" :key="row.key" class="flex flex-col gap-0.5 px-4 py-2" data-testid="magazine-issue-preview-row">
        <div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-sm">
          <span class="truncate font-medium text-foreground">{{ row.magazine }}</span>
          <template v-if="row.label">
            <span class="text-muted-foreground" aria-hidden="true">&middot;</span>
            <span class="text-foreground">{{ row.label }}</span>
          </template>
          <span
            v-if="row.kind"
            class="inline-flex shrink-0 items-center rounded-full bg-muted px-2 py-px text-[11px] font-medium text-muted-foreground"
          >
            {{ row.kind }}
          </span>
          <span v-if="!row.label" class="inline-flex items-center gap-1 text-xs text-warning">
            <TriangleAlert :size="11" class="shrink-0" aria-hidden="true" />
            {{ t('library.creator.folders.magazinePreview.noDate') }}
          </span>
        </div>
        <span class="truncate font-mono text-[11.5px] text-muted-foreground" dir="ltr" :title="row.path">{{ row.path }}</span>
      </li>
    </ul>
  </div>
</template>
