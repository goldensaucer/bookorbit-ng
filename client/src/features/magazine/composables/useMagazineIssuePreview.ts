import { onScopeDispose, ref, watch } from 'vue'
import type { MagazineIssuePreview, MagazineIssuePreviewSample } from '@bookorbit/types'
import { api } from '@/lib/api'

/** Folder edits come in bursts (a pasted path, a picker adding several), so the read waits for a pause. */
const READ_DELAY_MS = 300

type MagazineIssuePreviewOptions = {
  folders: () => string[]
  /** False for a books library, which gets no preview. */
  enabled: () => boolean
  /** True for a newspaper library, whose names the server reads by newspaper defaults. */
  newspapers?: () => boolean
  /** The library being edited. Its names then read as its scans read them, with what its hand edits teach. */
  libraryId?: () => number | null | undefined
  /** A newspaper library's section words as its editor has them. Its names then read by these, saved or not. */
  sectionWords?: () => string[] | undefined
}

/** A few real files from the chosen folders, read the way a magazine library's scan will read them. */
export function useMagazineIssuePreview(options: MagazineIssuePreviewOptions) {
  const samples = ref<MagazineIssuePreviewSample[]>([])
  const loading = ref(false)
  const failed = ref(false)
  let controller: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  function cancel() {
    if (timer) clearTimeout(timer)
    timer = null
    controller?.abort()
    controller = null
  }

  const forNewspapers = () => options.newspapers?.() === true
  const ofLibrary = () => options.libraryId?.() ?? null
  const bySectionWords = () => (forNewspapers() ? options.sectionWords?.() : undefined)

  async function read(folders: string[]): Promise<void> {
    cancel()
    const request = new AbortController()
    controller = request
    loading.value = true
    failed.value = false
    try {
      const response = await api('/api/v1/libraries/magazine-issues/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paths: folders,
          ...(forNewspapers() ? { contentType: 'newspapers' } : {}),
          ...(ofLibrary() !== null ? { libraryId: ofLibrary() } : {}),
          ...(bySectionWords() ? { newspaperSectionWords: bySectionWords() } : {}),
        }),
        signal: request.signal,
      })
      if (request !== controller) return
      if (!response.ok) {
        failed.value = true
        return
      }
      samples.value = ((await response.json()) as MagazineIssuePreview).samples
    } catch {
      if (request === controller) failed.value = true
    } finally {
      if (request === controller) loading.value = false
    }
  }

  function refresh() {
    const folders = options.folders()
    if (options.enabled() && folders.length > 0) void read(folders)
  }

  watch(
    () =>
      options.enabled()
        ? [forNewspapers() ? 'newspapers' : '', ofLibrary() ?? '', bySectionWords()?.join('\t') ?? '', ...options.folders()].join('\n')
        : '',
    (key) => {
      cancel()
      if (!key) {
        samples.value = []
        loading.value = false
        failed.value = false
        return
      }
      loading.value = true
      timer = setTimeout(refresh, READ_DELAY_MS)
    },
    { immediate: true },
  )

  onScopeDispose(cancel)

  return { samples, loading, failed, refresh }
}
