import { htmlToPlainText } from '../../../common/utils/html-to-text.utils';
import type { DiscoverySimilarBook } from '../../../db/schema';
import { sameAuthor, sameTitle } from './discovery-keys';

const DESCRIPTION_MAX_LENGTH = 600;
/** Goodreads names a cover's size in its file name; lists carry thumbnails too small for a card. */
const COVER_SIZE = /\._S[XY]\d+_\./;
const CARD_COVER_SIZE = '._SY475_.';

/**
 * A book as Goodreads serializes it for its search box and its "readers also enjoyed" lists. Both
 * come from the same serializer, with numbers sometimes sent as text.
 */
export interface GoodreadsBookSummary {
  bookId?: string | number;
  workId?: string | number;
  title?: string;
  /** The title without its series note: "Dune" for "Dune (Dune, #1)". */
  bookTitleBare?: string;
  author?: string | { name?: string } | null;
  imageUrl?: string;
  numPages?: string | number | null;
  avgRating?: string | number | null;
  ratingsCount?: string | number | null;
  description?: { html?: string } | string | null;
}

function idText(value: string | number | undefined): string | null {
  const text = typeof value === 'number' ? String(value) : value?.trim();
  return text && /^\d+$/.test(text) ? text : null;
}

function numberOrNull(value: string | number | null | undefined): number | null {
  if (value == null) return null;
  const parsed = typeof value === 'number' ? value : Number(value.replace(/,/g, ''));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function summaryTitle(summary: GoodreadsBookSummary): string | null {
  return summary.bookTitleBare?.trim() || summary.title?.trim() || null;
}

/** Goodreads pads a name it shares between several people with extra spaces; those are not part of the name. */
export function summaryAuthor(summary: GoodreadsBookSummary): string | null {
  const name = typeof summary.author === 'string' ? summary.author : summary.author?.name;
  return name?.replace(/\s+/g, ' ').trim() || null;
}

export function summaryWorkId(summary: GoodreadsBookSummary): string | null {
  return idText(summary.workId);
}

function shorten(text: string): string {
  if (text.length <= DESCRIPTION_MAX_LENGTH) return text;
  const cut = text.slice(0, DESCRIPTION_MAX_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > DESCRIPTION_MAX_LENGTH / 2 ? lastSpace : DESCRIPTION_MAX_LENGTH).trimEnd()}…`;
}

function summaryDescription(summary: GoodreadsBookSummary): string | null {
  const html = typeof summary.description === 'string' ? summary.description : summary.description?.html;
  if (!html) return null;
  // Line breaks kept and then folded, so a paragraph break becomes a space rather than nothing.
  const text = htmlToPlainText(html, { preserveLineBreaks: true }).replace(/\s+/g, ' ');
  return text ? shorten(text) : null;
}

function cardCoverUrl(url: string | undefined): string | null {
  if (!url || !/^https:\/\//.test(url) || /\/nophoto\//.test(url)) return null;
  return url.replace(COVER_SIZE, CARD_COVER_SIZE);
}

/** Null for an entry without the ids or the title a suggestion needs. */
export function toSimilarBook(summary: GoodreadsBookSummary): DiscoverySimilarBook | null {
  const workId = summaryWorkId(summary);
  const bookId = idText(summary.bookId);
  const title = summaryTitle(summary);
  if (!workId || !bookId || !title) return null;
  const pageCount = numberOrNull(summary.numPages);
  const ratingsCount = numberOrNull(summary.ratingsCount);
  return {
    workId,
    bookId,
    title,
    author: summaryAuthor(summary),
    imageUrl: cardCoverUrl(summary.imageUrl),
    rating: numberOrNull(summary.avgRating),
    ratingsCount: ratingsCount === null ? null : Math.round(ratingsCount),
    pageCount: pageCount === null || pageCount === 0 ? null : Math.round(pageCount),
    description: summaryDescription(summary),
  };
}

export interface WorkQuery {
  title: string;
  author: string | null;
}

/**
 * The work a search answer names for a book, or null when none of its hits is that book.
 *
 * A title search also returns study guides, summaries and same-named books, so a hit counts only
 * when its title and its author are the book's; among several that do, the most rated is the work
 * readers mean. A search by ISBN names one edition, so there either the title or the author
 * agreeing is enough, which lets a translated edition find its work.
 */
export function pickWorkId(hits: readonly GoodreadsBookSummary[], query: WorkQuery, byIsbn: boolean): string | null {
  let best: { workId: string; ratings: number } | null = null;
  for (const hit of hits) {
    const workId = summaryWorkId(hit);
    const title = summaryTitle(hit);
    if (!workId || !title) continue;
    const author = summaryAuthor(hit);
    const titleAgrees = sameTitle(title, query.title);
    const authorAgrees = query.author !== null && author !== null && sameAuthor(author, query.author);
    const matches = byIsbn ? titleAgrees || authorAgrees : titleAgrees && (query.author === null || authorAgrees);
    if (!matches) continue;
    const ratings = numberOrNull(hit.ratingsCount) ?? 0;
    if (!best || ratings > best.ratings) best = { workId, ratings };
  }
  return best?.workId ?? null;
}
