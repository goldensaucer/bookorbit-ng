import { computed, ref, watch, type Ref } from 'vue'
import { useRouter } from 'vue-router'
import { useSeriesNextBook } from '../../shared/composables/useSeriesNextBook'

/**
 * Offers the next issue of a magazine or newspaper on the last page of a PDF. The reader already
 * knows from the book it opened which title the PDF is an issue of, so the next issue is asked for
 * once, a page before the end, in whatever format it comes. A PDF that is no issue asks for nothing.
 */
export function useNextIssue(
  bookId: number,
  { seriesId, enabled, beforeOpen }: { seriesId: Ref<number | null>; enabled: Ref<boolean>; beforeOpen: () => Promise<void> },
) {
  const router = useRouter()
  const { nextBook, load } = useSeriesNextBook(null)
  const atLastPage = ref(false)
  const nearEnd = ref(false)
  const dismissed = ref(false)
  let asked = false
  let opening = false

  const nextIssue = computed(() => (enabled.value && atLastPage.value && !dismissed.value ? nextBook.value : null))

  function ask() {
    if (asked || !enabled.value || !nearEnd.value || seriesId.value === null) return
    asked = true
    void load(seriesId.value, bookId)
  }

  // A peek that turns into reading, or a title that arrives late, may already stand on the last page.
  watch([enabled, seriesId], ask)

  function followPage(pageNumber: number, totalPages: number) {
    atLastPage.value = totalPages > 0 && pageNumber >= totalPages
    nearEnd.value = totalPages > 0 && pageNumber >= totalPages - 1
    ask()
  }

  async function openNextIssue() {
    const target = nextBook.value
    if (!target || opening) return
    opening = true
    try {
      // The route keeps its name and only its params change, so the last page has to be written here.
      await beforeOpen()
      await router.push({ name: 'reader', params: { bookId: target.bookId, fileId: target.fileId }, query: { format: target.format } })
    } finally {
      opening = false
    }
  }

  function dismissNextIssue() {
    dismissed.value = true
  }

  return { nextIssue, followPage, openNextIssue, dismissNextIssue }
}
