import type { CbxReaderSettings, PdfReaderSettings } from '@bookorbit/types'

/**
 * How a magazine issue opens: a page at a time, the whole page in view, and on a wide screen the
 * cover alone followed by facing pages, as the printed issue is laid out. It sits under the
 * reader's own changes to an issue, so anything set while reading still wins.
 */
export const MAGAZINE_PDF_PROFILE: Partial<PdfReaderSettings> = {
  scrollMode: 'page',
  zoomMode: 'fit-page',
  spread: 'auto',
}

/**
 * The same layout for an issue scanned to CBZ or CBR. The cover stands alone before the facing
 * pages; when a scan group's credit page comes first, it stands alone too, so the pairs still meet.
 */
export function magazineComicProfile(coverPage: number): Partial<CbxReaderSettings> {
  return {
    scrollMode: 'paginated',
    fitMode: 'fit-page',
    viewMode: 'two-page',
    spreadAlignment: coverPage === 1 ? 'shifted' : 'normal',
  }
}
