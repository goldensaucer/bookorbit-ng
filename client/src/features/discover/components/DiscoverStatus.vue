<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Info, Loader2, TriangleAlert } from '@lucide/vue'
import type { DiscoveryOverview, DiscoveryRunStatus } from '@bookorbit/types'

const props = defineProps<{
  overview: DiscoveryOverview
  run: DiscoveryRunStatus
}>()

const { t } = useI18n()

type Notice = { tone: 'info' | 'warning'; text: string }

const progress = computed(() => {
  if (!props.run.running) return null
  const { phase, done, total } = props.run
  const counted = phase !== 'shelves' && total > 0
  return {
    text:
      phase && !(phase === 'shelves' && props.overview.hardcover !== 'connected')
        ? t(`discover.status.phase.${phase}`)
        : t('discover.status.starting'),
    count: counted ? t('discover.status.count', { done, total }) : null,
    percent: counted ? Math.min(100, Math.round((done / total) * 100)) : null,
  }
})

/** One line at most, the most pressing first: why there is nothing to read, then what the last run hit, then what is left. */
const notice = computed<Notice | null>(() => {
  if (props.run.running) return null
  const { goodreadsEnabled, lastOutcome, seeds } = props.overview
  if (!goodreadsEnabled) return { tone: 'warning', text: t('discover.status.goodreadsOff') }
  if (lastOutcome === 'blocked') return { tone: 'warning', text: t('discover.status.blocked') }
  if (lastOutcome === 'failed') return { tone: 'warning', text: t('discover.status.failed') }
  if (seeds.pending > 0) return { tone: 'info', text: t('discover.status.pending', { count: seeds.pending }) }
  return null
})
</script>

<template>
  <div v-if="progress" role="status" class="flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3" data-testid="discover-progress">
    <p class="flex items-center gap-2 text-sm text-foreground">
      <Loader2 class="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
      <span class="min-w-0 flex-1">{{ progress.text }}</span>
      <span v-if="progress.count" class="shrink-0 text-xs text-muted-foreground tabular-nums">{{ progress.count }}</span>
    </p>
    <div class="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <span
        v-if="progress.percent !== null"
        class="block h-full rounded-full bg-primary transition-[width] duration-500"
        :style="{ width: `${progress.percent}%` }"
      />
    </div>
    <p class="text-xs leading-5 text-muted-foreground">{{ t('discover.status.slowly') }}</p>
  </div>
  <p
    v-else-if="notice"
    :role="notice.tone === 'warning' ? 'alert' : 'status'"
    class="flex items-start gap-2 rounded-xl border px-4 py-3 text-sm leading-5"
    :class="notice.tone === 'warning' ? 'border-destructive/40 bg-destructive/10 text-foreground' : 'border-border bg-card text-muted-foreground'"
    data-testid="discover-notice"
  >
    <TriangleAlert v-if="notice.tone === 'warning'" class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
    <Info v-else class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <span>{{ notice.text }}</span>
  </p>
</template>
