<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RotateCcw, ScanText } from '@lucide/vue'
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import {
  MAGAZINE_ISSUE_DATE_PRECISIONS,
  MAGAZINE_ISSUE_KINDS,
  MAGAZINE_ISSUE_EDITION_MAX_LENGTH,
  MAGAZINE_ISSUE_LABEL_MAX_LENGTH,
  type BookDetail,
  type MagazineIssue,
  type MagazineIssueCoverReading,
} from '@bookorbit/types'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { formatDate } from '@/i18n/formatters'
import { useMagazineIssueCoverReading } from '../composables/useMagazineIssueCoverReading'
import { useMagazineIssueEditor } from '../composables/useMagazineIssueEditor'
import {
  automaticIssueLabel,
  endMonthYear,
  hasIssueEditionProblem,
  issueFormFrom,
  issueFormProblems,
  issueInputFromForm,
  withCoverReading,
  type IssueForm,
} from '../lib/issue-form'

const props = defineProps<{
  open: boolean
  bookId: number
  /** The magazine's name, shown under the title. */
  magazine: string | null
  issue: MagazineIssue | null
  /** The year a blank form starts in, such as the book's published year. */
  fallbackYear: number | null
  /** A cover reading to open with, filled in for checking, as "Suggest from cover" would. */
  reading?: MagazineIssueCoverReading | null
  /** The issue is a newspaper's: one day can have several files, told apart by their edition. */
  newspaper?: boolean
}>()

const emit = defineEmits<{
  close: []
  saved: [BookDetail]
}>()

const { t } = useI18n()
const editor = useMagazineIssueEditor()
const cover = useMagazineIssueCoverReading()
const form = ref<IssueForm>(issueFormFrom(props.issue, props.fallbackYear))

watch(
  () => props.open,
  (open) => {
    cover.clear()
    if (!open) return
    form.value = issueFormFrom(props.issue, props.fallbackYear)
    if (props.reading) {
      form.value = withCoverReading(form.value, props.reading)
      cover.result.value = props.reading
    }
    editor.clearFailure()
    void cover.checkAvailable()
  },
  { immediate: true },
)

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1)
const SEASONS = [
  { month: '1', key: 'winterStart' },
  { month: '3', key: 'spring' },
  { month: '6', key: 'summer' },
  { month: '9', key: 'autumn' },
  { month: '12', key: 'winterEnd' },
] as const
const QUARTERS = ['1', '2', '3', '4'] as const

const monthOptions = computed(() =>
  MONTHS.map((month) => ({ value: String(month), label: formatDate(new Date(Date.UTC(2024, month - 1, 1)), { month: 'long', timeZone: 'UTC' }) })),
)
// The months a double issue can run to, from the one after its first, each with the year it falls in.
const endMonthOptions = computed(() => {
  const month = Number(form.value.month)
  const year = /^\d{4}$/.test(form.value.year.trim()) ? Number(form.value.year) : null
  return MONTHS.slice(0, 11).map((step) => {
    const endMonth = ((month - 1 + step) % 12) + 1
    const date = new Date(Date.UTC(year === null ? 2024 : endMonthYear(year, month, endMonth), endMonth - 1, 1))
    const shown = formatDate(date, year === null ? { month: 'long', timeZone: 'UTC' } : { month: 'long', year: 'numeric', timeZone: 'UTC' })
    return { value: String(endMonth), label: t('book.detail.details.issueEditor.endMonthOption', { month: shown }) }
  })
})

watch(
  () => form.value.month,
  (month) => {
    if (form.value.endMonth === month) form.value.endMonth = ''
  },
)

const problems = computed(() => issueFormProblems(form.value))
const editionProblem = computed(() => hasIssueEditionProblem(form.value))
const input = computed(() => issueInputFromForm(form.value))
const automaticLabel = computed(() => automaticIssueLabel(form.value))
const shownLabel = computed(() => form.value.label.trim() || automaticLabel.value)
const usesYear = computed(() => form.value.precision !== '' && form.value.precision !== 'day')
const isHandEdited = computed(() => props.issue?.source === 'manual')
const failureMessage = computed(() => (editor.failure.value ? t(`book.detail.details.issueEditor.failed.${editor.failure.value}`) : null))
const coverNote = computed(() => {
  if (cover.failure.value) return t(`book.detail.details.issueEditor.cover.failed.${cover.failure.value}`)
  const reading = cover.result.value
  if (!reading) return null
  const printed = [reading.printed.date, reading.printed.number, reading.printed.volume, reading.printed.kind].filter((text) => text !== null)
  const read = printed.length > 0 ? t('book.detail.details.issueEditor.cover.printed', { text: printed.map((text) => `"${text}"`).join(', ') }) : null
  const outcome = reading.issue ? t('book.detail.details.issueEditor.cover.check') : t('book.detail.details.issueEditor.cover.nothing')
  return [read, outcome].filter(Boolean).join(' ')
})

function handleOpenChange(open: boolean) {
  if (!open && !editor.busy.value) emit('close')
}

function handleCancel() {
  emit('close')
}

function handleUseAutomaticLabel() {
  form.value.label = ''
}

async function handleSuggestFromCover() {
  const reading = await cover.read(props.bookId)
  if (reading) form.value = withCoverReading(form.value, reading)
}

async function handleSave() {
  if (!input.value) return
  const updated = await editor.save(props.bookId, input.value)
  if (updated) emit('saved', updated)
}

async function handleReset() {
  const updated = await editor.reset(props.bookId)
  if (updated) emit('saved', updated)
}
</script>

<template>
  <DialogRoot :open="props.open" @update:open="handleOpenChange">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-50 bg-scrim" />
      <DialogContent
        class="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-lg border border-border bg-card p-5 shadow-xl"
        data-testid="magazine-issue-editor"
      >
        <DialogTitle class="text-base font-semibold text-foreground">{{ t('book.detail.details.issueEditor.title') }}</DialogTitle>
        <DialogDescription class="mt-1 text-sm text-muted-foreground">
          {{ props.magazine ?? t('book.detail.details.issueEditor.description') }}
        </DialogDescription>

        <form class="mt-4 flex flex-col gap-4" @submit.prevent="handleSave">
          <div v-if="cover.available.value" class="flex flex-col gap-2" data-testid="issue-editor-cover">
            <button
              type="button"
              class="inline-flex h-8 items-center gap-1.5 self-start rounded-md border border-input bg-background px-2.5 text-sm text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              :title="t('book.detail.details.issueEditor.cover.suggestHint')"
              :disabled="cover.reading.value || editor.busy.value"
              data-testid="issue-editor-suggest"
              @click="handleSuggestFromCover"
            >
              <ScanText class="size-3.5" />
              {{ cover.reading.value ? t('book.detail.details.issueEditor.cover.reading') : t('book.detail.details.issueEditor.cover.suggest') }}
            </button>
            <p
              v-if="coverNote"
              class="text-xs"
              :class="cover.failure.value ? 'text-destructive' : 'text-muted-foreground'"
              aria-live="polite"
              data-testid="issue-editor-cover-note"
            >
              {{ coverNote }}
            </p>
          </div>

          <div class="flex flex-col gap-1.5">
            <label for="issue-editor-precision" class="text-xs font-medium text-muted-foreground">{{
              t('book.detail.details.issueEditor.date')
            }}</label>
            <Select id="issue-editor-precision" v-model="form.precision" data-testid="issue-editor-precision">
              <option value="">{{ t('book.detail.details.issueEditor.precision.none') }}</option>
              <option v-for="precision in MAGAZINE_ISSUE_DATE_PRECISIONS" :key="precision" :value="precision">
                {{ t(`book.detail.details.issueEditor.precision.${precision}`) }}
              </option>
            </Select>
            <div v-if="form.precision !== ''" class="flex gap-2">
              <Input
                v-if="form.precision === 'day'"
                v-model="form.day"
                type="date"
                :aria-label="t('book.detail.details.issueEditor.day')"
                :aria-invalid="problems.date"
                data-testid="issue-editor-day"
              />
              <Select
                v-if="form.precision === 'month'"
                v-model="form.month"
                :aria-label="t('book.detail.details.issueEditor.month')"
                data-testid="issue-editor-month"
              >
                <option v-for="option in monthOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </Select>
              <Select v-if="form.precision === 'season'" v-model="form.season" :aria-label="t('book.detail.details.issueEditor.season')">
                <option v-for="season in SEASONS" :key="season.month" :value="season.month">
                  {{ t(`book.detail.details.issueEditor.seasons.${season.key}`) }}
                </option>
              </Select>
              <Select v-if="form.precision === 'quarter'" v-model="form.quarter" :aria-label="t('book.detail.details.issueEditor.quarter')">
                <option v-for="quarter in QUARTERS" :key="quarter" :value="quarter">
                  {{ t('book.detail.details.issueEditor.quarterOption', { quarter }) }}
                </option>
              </Select>
              <Input
                v-if="form.precision === 'week'"
                v-model="form.week"
                inputmode="numeric"
                class="w-24"
                :aria-label="t('book.detail.details.issueEditor.week')"
                :placeholder="t('book.detail.details.issueEditor.week')"
                :aria-invalid="problems.date"
              />
              <Input
                v-if="usesYear"
                v-model="form.year"
                inputmode="numeric"
                maxlength="4"
                class="w-24"
                :aria-label="t('book.detail.details.issueEditor.year')"
                :placeholder="t('book.detail.details.issueEditor.year')"
                :aria-invalid="problems.date"
                data-testid="issue-editor-year"
              />
            </div>
            <p v-if="problems.date" class="text-xs text-destructive" role="alert">{{ t('book.detail.details.issueEditor.dateInvalid') }}</p>
            <Select
              v-if="form.precision === 'month'"
              v-model="form.endMonth"
              :aria-label="t('book.detail.details.issueEditor.endMonth')"
              data-testid="issue-editor-end-month"
            >
              <option value="">{{ t('book.detail.details.issueEditor.singleIssue') }}</option>
              <option v-for="option in endMonthOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </Select>
            <template v-if="form.precision === 'day'">
              <label for="issue-editor-end-day" class="text-xs text-muted-foreground">{{ t('book.detail.details.issueEditor.endDay') }}</label>
              <Input
                id="issue-editor-end-day"
                v-model="form.endDay"
                type="date"
                :min="form.day"
                :aria-invalid="problems.endDate"
                data-testid="issue-editor-end-day"
              />
              <p v-if="problems.endDate" class="text-xs text-destructive" role="alert">
                {{ t('book.detail.details.issueEditor.endDateInvalid') }}
              </p>
            </template>
          </div>

          <div class="grid grid-cols-[3fr_2fr] gap-3">
            <div class="flex flex-col gap-1.5">
              <label for="issue-editor-number" class="text-xs font-medium text-muted-foreground">{{
                t('book.detail.details.issueEditor.number')
              }}</label>
              <div class="flex items-center gap-1.5">
                <Input
                  id="issue-editor-number"
                  v-model="form.issueNumber"
                  inputmode="numeric"
                  :aria-invalid="problems.issueNumber"
                  data-testid="issue-editor-number"
                />
                <span class="text-xs text-muted-foreground">{{ t('book.detail.details.issueEditor.numberTo') }}</span>
                <Input
                  v-model="form.issueNumberEnd"
                  inputmode="numeric"
                  :aria-label="t('book.detail.details.issueEditor.numberEnd')"
                  :title="t('book.detail.details.issueEditor.numberEnd')"
                  :aria-invalid="problems.issueNumberEnd"
                  data-testid="issue-editor-number-end"
                />
              </div>
            </div>
            <div class="flex flex-col gap-1.5">
              <label for="issue-editor-volume" class="text-xs font-medium text-muted-foreground">{{
                t('book.detail.details.issueEditor.volume')
              }}</label>
              <Input
                id="issue-editor-volume"
                v-model="form.issueVolume"
                inputmode="numeric"
                :aria-invalid="problems.issueVolume"
                data-testid="issue-editor-volume"
              />
            </div>
            <p v-if="problems.issueNumber || problems.issueVolume" class="col-span-2 text-xs text-destructive" role="alert">
              {{ t('book.detail.details.issueEditor.numberInvalid') }}
            </p>
            <p v-else-if="problems.issueNumberEnd" class="col-span-2 text-xs text-destructive" role="alert">
              {{ t('book.detail.details.issueEditor.numberEndInvalid') }}
            </p>
          </div>

          <div class="flex flex-col gap-1.5">
            <label for="issue-editor-kind" class="text-xs font-medium text-muted-foreground">{{ t('book.detail.details.issueEditor.kind') }}</label>
            <Select id="issue-editor-kind" v-model="form.kind" data-testid="issue-editor-kind">
              <option v-for="kind in MAGAZINE_ISSUE_KINDS" :key="kind" :value="kind">
                {{ kind === 'regular' ? t('book.detail.details.issueEditor.regularKind') : t(`book.detail.details.issueKinds.${kind}`) }}
              </option>
            </Select>
          </div>

          <div v-if="newspaper" class="flex flex-col gap-1.5">
            <label for="issue-editor-edition" class="text-xs font-medium text-muted-foreground">{{
              t('book.detail.details.issueEditor.edition')
            }}</label>
            <Input
              id="issue-editor-edition"
              v-model="form.edition"
              :maxlength="MAGAZINE_ISSUE_EDITION_MAX_LENGTH"
              :aria-invalid="editionProblem"
              data-testid="issue-editor-edition"
            />
            <p v-if="editionProblem" class="text-xs text-destructive" role="alert">{{ t('book.detail.details.issueEditor.editionInvalid') }}</p>
            <p v-else class="text-xs text-muted-foreground">{{ t('book.detail.details.issueEditor.editionHint') }}</p>
          </div>

          <div class="flex flex-col gap-1.5">
            <div class="flex items-baseline justify-between gap-2">
              <label for="issue-editor-label" class="text-xs font-medium text-muted-foreground">{{
                t('book.detail.details.issueEditor.label')
              }}</label>
              <button
                v-if="form.label.trim()"
                type="button"
                class="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                @click="handleUseAutomaticLabel"
              >
                {{ t('book.detail.details.issueEditor.useAutomaticLabel') }}
              </button>
            </div>
            <Input
              id="issue-editor-label"
              v-model="form.label"
              :maxlength="MAGAZINE_ISSUE_LABEL_MAX_LENGTH"
              :placeholder="automaticLabel ?? t('book.detail.details.issueEditor.noLabel')"
              data-testid="issue-editor-label"
            />
            <p class="text-xs text-muted-foreground" data-testid="issue-editor-shown-as">
              {{ t('book.detail.details.issueEditor.shownAs', { label: shownLabel ?? t('book.detail.details.issueEditor.noLabel') }) }}
            </p>
          </div>

          <p v-if="failureMessage" class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            {{ failureMessage }}
          </p>

          <div class="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <button
              v-if="isHandEdited"
              type="button"
              class="inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              :title="t('book.detail.details.issueEditor.resetHint')"
              :disabled="editor.busy.value"
              data-testid="issue-editor-reset"
              @click="handleReset"
            >
              <RotateCcw class="size-3.5" />
              {{ t('book.detail.details.issueEditor.reset') }}
            </button>
            <div class="flex flex-col-reverse gap-2 sm:ms-auto sm:flex-row">
              <button
                type="button"
                class="h-9 rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="editor.busy.value"
                @click="handleCancel"
              >
                {{ t('common.cancel') }}
              </button>
              <button
                type="submit"
                class="h-9 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="editor.busy.value || input === null"
                data-testid="issue-editor-save"
              >
                {{ editor.busy.value ? t('book.detail.details.saving') : t('common.save') }}
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
