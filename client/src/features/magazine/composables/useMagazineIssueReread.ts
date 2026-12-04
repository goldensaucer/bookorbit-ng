import { computed, onScopeDispose, watch, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import type { RegexMetadataReapplyJob } from '@bookorbit/types'

import { useLibraryJob } from '@/features/library/composables/useLibraryJob'
import { i18n } from '@/i18n'
import { formatNumber } from '@/i18n/formatters'

const { t } = i18n.global

const ERROR_KEYS: Record<string, string> = {
  REGEX_REAPPLY_ALREADY_RUNNING: 'alreadyRunning',
  REGEX_REAPPLY_BUSY: 'busy',
}

function progressOf(job: RegexMetadataReapplyJob | null): { done: string; total: string } | null {
  return job && job.total > 0 ? { done: formatNumber(job.processed), total: formatNumber(job.total) } : null
}

/**
 * Re-reads every issue of a magazine library from its path and archive folders. A scan skips files
 * that did not change, so this is how a better issue parser reaches the issues already there.
 */
export function useMagazineIssueReread(libraryId: Ref<number | null>, onFinished: () => void) {
  const reread = useLibraryJob<RegexMetadataReapplyJob>(libraryId, {
    path: (id) => `/api/v1/scanner/libraries/${id}/reapply-regex-metadata`,
    errorKeys: ERROR_KEYS,
    errorPrefix: 'views.library.magazines.reread.errors.',
  })
  // Set only for a run started here, so opening a library mid-run shows its progress in the menu without a toast.
  let toastId: string | number | undefined

  const label = computed(() => {
    if (!reread.running.value) return t('views.library.magazines.reread.action')
    const progress = progressOf(reread.job.value)
    return progress ? t('views.library.magazines.reread.actionRunning', progress) : t('views.library.magazines.reread.running')
  })

  watch(reread.job, (job, previous) => {
    if (toastId === undefined) return
    if (job?.status === 'running') {
      const progress = progressOf(job)
      toast.loading(t('views.library.magazines.reread.running'), {
        id: toastId,
        description: progress ? t('views.library.magazines.reread.progress', progress) : undefined,
      })
      return
    }
    if (previous?.status !== 'running') return
    if (job?.status === 'completed') {
      toast.success(t('views.library.magazines.reread.done', { count: job.updated }), {
        id: toastId,
        description: job.failed > 0 ? t('views.library.magazines.reread.unreadable', { count: job.failed }) : undefined,
      })
      onFinished()
    } else {
      toast.error(t('views.library.magazines.reread.stopped'), { id: toastId })
    }
    toastId = undefined
  })

  async function start(): Promise<void> {
    if (reread.running.value || libraryId.value === null) return
    toastId = toast.loading(t('views.library.magazines.reread.running'))
    await reread.start()
    if (reread.errorKey.value && toastId !== undefined) {
      toast.error(t(reread.errorKey.value), { id: toastId })
      toastId = undefined
    }
  }

  // The run goes on without the page; the menu shows its progress again when the library is opened.
  onScopeDispose(() => {
    if (toastId !== undefined) toast.dismiss(toastId)
  })

  return { running: reread.running, label, start }
}
