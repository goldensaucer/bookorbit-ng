<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  years: number[]
  activeYear: number | null
  /** The year being loaded for a jump, shown busy until it lands. */
  jumpingYear: number | null
}>()

const emit = defineEmits<{
  jump: [year: number]
}>()

const { t } = useI18n()
const strip = ref<HTMLElement | null>(null)

function handleJump(year: number) {
  emit('jump', year)
}

// Keeps the year in view on the strip itself without scrolling the page around it.
watch(
  () => props.activeYear,
  async (year) => {
    await nextTick()
    const container = strip.value
    const button = container?.querySelector<HTMLElement>(`[data-year="${year}"]`)
    if (!container || !button) return
    const left = button.offsetLeft
    if (left < container.scrollLeft) container.scrollLeft = left
    else if (left + button.offsetWidth > container.scrollLeft + container.clientWidth) {
      container.scrollLeft = left + button.offsetWidth - container.clientWidth
    }
  },
)
</script>

<template>
  <nav :aria-label="t('series.detail.jumpToYear')" data-testid="issue-year-jump-bar">
    <div ref="strip" class="relative flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]">
      <button
        v-for="year in years"
        :key="year"
        type="button"
        :data-year="year"
        :aria-current="year === activeYear ? 'true' : undefined"
        :aria-busy="year === jumpingYear ? 'true' : undefined"
        class="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="year === activeYear ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'"
        @click="handleJump(year)"
      >
        <span :class="{ 'animate-pulse': year === jumpingYear }">{{ year }}</span>
      </button>
    </div>
  </nav>
</template>
