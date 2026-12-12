<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { toast } from 'vue-sonner'
import { Compass, RefreshCw } from '@lucide/vue'
import { Permission, type DiscoverySuggestion } from '@bookorbit/types'
import PageTitleRow from '@/components/page-header/PageTitleRow.vue'
import { usePermissions } from '@/features/auth/composables/usePermissions'
import { useBookRequestVisibility } from '@/features/book-requests/composables/useBookRequestVisibility'
import { formatNumber, formatRelativeTimeFromNow } from '@/i18n/formatters'
import DiscoverStatus from '../components/DiscoverStatus.vue'
import DiscoverSuggestionCard from '../components/DiscoverSuggestionCard.vue'
import { useDiscover } from '../composables/useDiscover'
import { DISCOVER_FILTERS, matchesFilter, type DiscoverFilter } from '../lib/discover-links'

const TOGGLE =
  'inline-flex h-7 items-center gap-1.5 rounded-xs px-2.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'

const { t } = useI18n()
const { hasPermission } = usePermissions()
const { showBookRequests } = useBookRequestVisibility()
const { overview, loading, failed, run, open, load, refresh, dismiss, restore, restoreAll } = useDiscover()

const filter = ref<DiscoverFilter>('all')

const canRequest = computed(() => hasPermission(Permission.BookRequestAccess) && showBookRequests.value)
const suggestions = computed(() => overview.value?.suggestions ?? [])
const shown = computed(() => suggestions.value.filter((suggestion) => matchesFilter(suggestion, filter.value)))
const filterCounts = computed<Record<DiscoverFilter, number>>(() => {
  const owned = suggestions.value.filter((suggestion) => suggestion.libraryBook !== null).length
  return { all: suggestions.value.length, new: suggestions.value.length - owned, owned }
})
const canRefresh = computed(() => !!overview.value && overview.value.goodreadsEnabled && overview.value.seeds.total > 0 && !run.value.running)
const updated = computed(() => (overview.value?.lastRefreshedAt ? formatRelativeTimeFromNow(overview.value.lastRefreshedAt) : null))

/** Why the page has no cards, when it has none. Null while there is something to show or still loading. */
const emptyKind = computed<'noReads' | 'searching' | 'nothing' | 'filtered' | null>(() => {
  const current = overview.value
  if (!current) return null
  if (current.seeds.total === 0) return 'noReads'
  if (suggestions.value.length === 0) return run.value.running ? 'searching' : 'nothing'
  return shown.value.length === 0 ? 'filtered' : null
})

onMounted(() => {
  void open()
})

function toggleClass(active: boolean) {
  return [TOGGLE, active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground']
}

function handleFilter(next: DiscoverFilter) {
  filter.value = next
}

function handleRetry() {
  void load()
}

async function handleRefresh() {
  if (!(await refresh())) toast.error(t('discover.refreshFailed'))
}

async function handleDismiss(suggestion: DiscoverySuggestion) {
  if (!(await dismiss(suggestion))) {
    toast.error(t('discover.dismissFailed'))
    return
  }
  toast(t('discover.dismissed', { title: suggestion.title }), {
    action: {
      label: t('common.undo'),
      onClick: () => {
        void undoDismiss(suggestion.workId)
      },
    },
  })
}

async function undoDismiss(workId: string) {
  if (!(await restore(workId))) toast.error(t('discover.restoreFailed'))
}

async function handleRestoreAll() {
  if (!(await restoreAll())) toast.error(t('discover.restoreFailed'))
}
</script>

<template>
  <div class="flex w-full flex-col gap-4 pt-2 pb-4">
    <PageTitleRow class="shrink-0" :eyebrow="t('components.sidebar.zones.reading')" :title="t('discover.title')" :icon="Compass">
      <template v-if="overview && overview.seeds.total > 0" #facts>
        <span class="truncate max-sm:hidden">
          {{ t('discover.basedOn', { count: overview.seeds.used, formatted: formatNumber(overview.seeds.used) }) }}
        </span>
        <template v-if="updated">
          <span class="max-lg:hidden" aria-hidden="true">&middot;</span>
          <span class="truncate max-lg:hidden">{{ t('discover.updated', { when: updated }) }}</span>
        </template>
      </template>
      <template #actions>
        <button
          type="button"
          class="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border px-3 text-sm text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50 max-sm:size-8 max-sm:justify-center max-sm:px-0"
          :aria-label="t('discover.refresh')"
          :disabled="!canRefresh"
          data-testid="discover-refresh"
          @click="handleRefresh"
        >
          <RefreshCw class="size-3.5" :class="{ 'animate-spin motion-reduce:animate-none': run.running }" aria-hidden="true" />
          <span class="max-sm:hidden">{{ t('discover.refresh') }}</span>
        </button>
      </template>
    </PageTitleRow>

    <div v-if="failed" role="alert" class="rounded-md border border-destructive bg-destructive/10 px-4 py-3 text-sm text-destructive">
      {{ t('discover.loadFailed') }}
      <button type="button" class="ms-2 font-semibold underline underline-offset-2" @click="handleRetry">{{ t('common.retry') }}</button>
    </div>

    <div v-else-if="!overview" class="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" :aria-busy="loading" aria-hidden="true">
      <span v-for="card in 6" :key="card" class="h-48 rounded-xl bg-muted/50" />
    </div>

    <template v-else>
      <DiscoverStatus :overview="overview" :run="run" />

      <div v-if="suggestions.length > 0 || overview.dismissedCount > 0" class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div
          v-if="suggestions.length > 0"
          class="flex h-9 shrink-0 items-center gap-0.5 rounded-md border border-border bg-muted/40 p-0.5"
          role="group"
          :aria-label="t('discover.filter.label')"
        >
          <button
            v-for="option in DISCOVER_FILTERS"
            :key="option"
            type="button"
            :class="toggleClass(filter === option)"
            :aria-pressed="filter === option"
            :data-testid="`discover-filter-${option}`"
            @click="handleFilter(option)"
          >
            {{ t(`discover.filter.${option}`) }}
            <b class="font-bold tabular-nums">{{ formatNumber(filterCounts[option]) }}</b>
          </button>
        </div>
        <p v-if="overview.dismissedCount > 0" class="text-[13px] text-muted-foreground" data-testid="discover-dismissed">
          {{ t('discover.dismissedCount', { count: overview.dismissedCount }) }}
          <button type="button" class="ms-1 font-semibold text-foreground underline underline-offset-2" @click="handleRestoreAll">
            {{ t('discover.restoreAll') }}
          </button>
        </p>
      </div>

      <div
        v-if="emptyKind"
        class="flex min-h-64 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/45 px-6 py-10 text-center"
        data-testid="discover-empty"
      >
        <Compass class="size-8 text-muted-foreground" aria-hidden="true" />
        <h2 class="text-base font-semibold text-foreground">{{ t(`discover.empty.${emptyKind}.title`) }}</h2>
        <p class="max-w-md text-sm leading-6 text-muted-foreground">{{ t(`discover.empty.${emptyKind}.hint`) }}</p>
        <RouterLink
          v-if="emptyKind === 'noReads' && overview.hardcover === 'not_connected'"
          :to="{ name: 'settings-hardcover' }"
          class="mt-3 inline-flex h-9 items-center rounded-md border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          {{ t('discover.empty.connectHardcover') }}
        </RouterLink>
      </div>

      <ul v-else class="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" :aria-label="t('discover.listLabel')">
        <li v-for="suggestion in shown" :key="suggestion.workId" class="flex min-w-0">
          <DiscoverSuggestionCard class="flex-1" :suggestion="suggestion" :can-request="canRequest" @dismiss="handleDismiss" />
        </li>
      </ul>

      <div
        v-if="suggestions.length > 0 || overview.seeds.unmatched > 0"
        class="flex flex-col gap-1 text-xs leading-5 text-muted-foreground"
        data-testid="discover-footnote"
      >
        <p v-if="suggestions.length > 0">{{ t('discover.source') }}</p>
        <p v-if="overview.seeds.unmatched > 0">{{ t('discover.unmatched', { count: overview.seeds.unmatched }) }}</p>
      </div>
    </template>
  </div>
</template>
