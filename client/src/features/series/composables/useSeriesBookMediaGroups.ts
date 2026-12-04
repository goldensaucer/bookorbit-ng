import { getBookMediaProfile, type BookCard, type ConcreteBookMediaKind } from '@bookorbit/types'

export const SERIES_BOOK_MEDIA_GROUP_DEFS = [
  { key: 'books', label: 'Books', mediaKind: 'ebook' },
  { key: 'audiobooks', label: 'Audiobooks', mediaKind: 'audiobook' },
  { key: 'comics', label: 'Comics', mediaKind: 'comic' },
] as const satisfies readonly { key: string; label: string; mediaKind: ConcreteBookMediaKind }[]

export type SeriesBookMediaGroupKey = (typeof SERIES_BOOK_MEDIA_GROUP_DEFS)[number]['key']

export type SeriesBookMediaGroup = {
  key: SeriesBookMediaGroupKey
  label: string
  mediaKind: ConcreteBookMediaKind
  books: BookCard[]
}

export type SeriesBookMediaGroupOptions = {
  /** A magazine's scanned CBZ or CBR issues are issues like its PDFs, so print stays in one group. */
  printAsOne?: boolean
}

export function getSeriesBookMediaGroupKeys(book: BookCard, options: SeriesBookMediaGroupOptions = {}): SeriesBookMediaGroupKey[] {
  const profile = getBookMediaProfile(book.files)
  const keys: SeriesBookMediaGroupKey[] = []

  if (profile.hasEbook || (options.printAsOne && profile.hasComic)) keys.push('books')
  if (profile.hasAudio) keys.push('audiobooks')
  if (profile.hasComic && !options.printAsOne) keys.push('comics')

  return keys.length > 0 ? keys : ['books']
}

export function groupSeriesBooksByMedia(books: BookCard[], options: SeriesBookMediaGroupOptions = {}): SeriesBookMediaGroup[] {
  const grouped = new Map<SeriesBookMediaGroupKey, BookCard[]>(SERIES_BOOK_MEDIA_GROUP_DEFS.map((group) => [group.key, []]))

  for (const book of books) {
    for (const key of getSeriesBookMediaGroupKeys(book, options)) {
      grouped.get(key)?.push(book)
    }
  }

  return SERIES_BOOK_MEDIA_GROUP_DEFS.map((group) => ({
    ...group,
    books: grouped.get(group.key) ?? [],
  }))
}
