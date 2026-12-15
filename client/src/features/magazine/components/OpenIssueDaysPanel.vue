<script setup lang="ts">
import { computed, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { CalendarDays } from '@lucide/vue'
import { magazineIssueDateLabel, SIX_DIGIT_DAY_ORDERS, type SixDigitDayOrder } from '@bookorbit/types'
import { Button } from '@/components/ui/button'
import { useOpenIssueDays } from '../composables/useOpenIssueDays'

const props = defineProps<{
  seriesId: number | null
  libraryId: number | null
  /** Changes when issues were edited elsewhere on the page, so what is still open is asked again. */
  refreshKey?: number
}>()

const emit = defineEmits<{
  /** Issues were dated or read again, so the page's listing is out of date. */
  changed: []
}>()

const { t } = useI18n()
const { open, picking, failed, continuing, pick, reload } = useOpenIssueDays({
  seriesId: toRef(props, 'seriesId'),
  libraryId: toRef(props, 'libraryId'),
  enabled: computed(() => props.seriesId !== null),
})

const example = computed(() => open.value?.example ?? null)
const choices = computed(() =>
  SIX_DIGIT_DAY_ORDERS.map((order) => ({
    order,
    label: magazineIssueDateLabel(example.value?.days[order] ?? null, 'day') ?? '',
    hint: t(order === 'year-first' ? 'series.openIssueDays.yearFirst' : 'series.openIssueDays.yearLast'),
  })),
)

watch(() => props.refreshKey, reload)
watch(continuing, (now, before) => {
  if (before && !now) emit('changed')
})

async function handlePick(order: SixDigitDayOrder) {
  if (await pick(order)) emit('changed')
}
</script>

<template>
  <section
    v-if="example || continuing"
    class="mb-3 rounded-md border border-border bg-muted/40 px-3 py-2.5"
    aria-live="polite"
    data-testid="open-issue-days"
  >
    <div class="flex items-start gap-2">
      <CalendarDays :size="16" class="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p v-if="continuing" class="text-xs text-muted-foreground" data-testid="open-issue-days-continuing">
        {{ t('series.openIssueDays.continuing') }}
      </p>
      <div v-else-if="example" class="min-w-0">
        <p class="text-sm font-medium text-foreground">{{ t('series.openIssueDays.heading', { count: open?.count ?? 0 }) }}</p>
        <p class="mt-0.5 text-xs text-muted-foreground">{{ t('series.openIssueDays.explain') }}</p>
        <p class="mt-2 break-all text-xs text-foreground" data-testid="open-issue-days-file">
          {{ t('series.openIssueDays.question', { file: example.fileName }) }}
        </p>
        <div class="mt-2 flex flex-wrap gap-2">
          <Button
            v-for="choice in choices"
            :key="choice.order"
            size="sm"
            variant="outline"
            :disabled="picking !== null"
            :data-testid="`open-issue-days-${choice.order}`"
            @click="handlePick(choice.order)"
          >
            {{ choice.label }}
            <span class="ml-1.5 text-muted-foreground">{{ choice.hint }}</span>
          </Button>
        </div>
        <p v-if="failed" class="mt-2 text-xs text-destructive">{{ t('series.openIssueDays.failed') }}</p>
      </div>
    </div>
  </section>
</template>
