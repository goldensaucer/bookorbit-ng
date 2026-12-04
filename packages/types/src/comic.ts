/** `GET /cbz/files/:fileId/pages`: how many readable pages a CBZ, CBR or CB7 file has. */
export interface ComicPageCountResponse {
  pageCount: number;
  /**
   * The page that is the cover, when it is not the first: a scan group's credit page often sorts
   * ahead of it. Absent when the first page is the cover, and from servers that do not look.
   */
  coverPage?: number;
}
