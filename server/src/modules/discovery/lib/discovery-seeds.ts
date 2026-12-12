import { lookupKey } from './discovery-keys';

const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;
/** Years after which a read counts for about two thirds as much as one finished today. */
const RECENCY_SCALE_YEARS = 3;
const UNDATED_RECENCY = 0.6;
/** Below this many stars a finished book says what the reader did not want more of. */
const MIN_SEED_RATING = 3;

export interface FinishedBook {
  title: string | null;
  authors: readonly string[];
  isbn: string | null;
  /** The library book, when the read is of one that still exists. */
  bookId: number | null;
  /** `YYYY-MM-DD`, or null when the read has no finish date. */
  endedOn: string | null;
  /** Stars out of five, halves allowed; null when unrated. */
  rating: number | null;
}

/** A finished book chosen to shape suggestions. */
export interface DiscoverySeed {
  /** What its Goodreads work is remembered under. */
  key: string;
  title: string;
  author: string | null;
  isbn: string | null;
  bookId: number | null;
  weight: number;
}

function ratingFactor(rating: number | null): number {
  if (rating === null) return 1;
  if (rating >= 4.5) return 1.5;
  if (rating >= 4) return 1.25;
  if (rating >= 3.5) return 0.9;
  return 0.6;
}

function recencyFactor(endedOn: string | null, now: Date): number {
  const ended = endedOn ? Date.parse(endedOn) : Number.NaN;
  if (Number.isNaN(ended)) return UNDATED_RECENCY;
  const years = Math.max(0, now.getTime() - ended) / MS_PER_YEAR;
  return 0.5 + 0.5 * Math.exp(-years / RECENCY_SCALE_YEARS);
}

/**
 * Finished books in the order they say most about what a reader wants next: well rated and recent
 * first. A book rated under three stars is left out, and a book read more than once counts once,
 * at its strongest.
 */
export function buildSeeds(finished: readonly FinishedBook[], now: Date): DiscoverySeed[] {
  const byKey = new Map<string, DiscoverySeed>();
  for (const book of finished) {
    const title = book.title?.trim();
    if (!title) continue;
    if (book.rating !== null && book.rating < MIN_SEED_RATING) continue;
    const author = book.authors[0]?.trim() || null;
    const key = lookupKey(title, author);
    if (!key) continue;
    const weight = ratingFactor(book.rating) * recencyFactor(book.endedOn, now);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { key, title, author, isbn: book.isbn, bookId: book.bookId, weight });
      continue;
    }
    existing.weight = Math.max(existing.weight, weight);
    existing.bookId ??= book.bookId;
    existing.isbn ??= book.isbn;
  }
  return [...byKey.values()].sort((a, b) => b.weight - a.weight);
}
