import type { DiscoverySimilarBook } from '../../../db/schema';
import { authorKey } from './discovery-keys';

/** How fast a list's later entries count for less: the ninth counts half as much as the first. */
const RANK_HALF_LIFE = 8;
const BECAUSE_OF_LIMIT = 3;
/** One author's books in a single set of suggestions. */
const MAX_PER_AUTHOR = 3;
/** Ratings below which an average says little. */
const FEW_RATINGS = 50;
/** Ratings above which a book is one most readers have already heard of. */
const WIDELY_KNOWN_RATINGS = 500_000;

/** A finished book and the list of what its readers also enjoyed. */
export interface RankSeed {
  workId: string;
  title: string;
  bookId: number | null;
  weight: number;
  items: readonly DiscoverySimilarBook[];
}

export interface RankInput {
  seeds: readonly RankSeed[];
  /** Works never to suggest: dismissed ones. Every seed's own work is left out as well. */
  excludedWorkIds: ReadonlySet<string>;
  /** Whether a title and author is a book the reader has already finished. */
  isRead: (title: string, author: string | null) => boolean;
  limit: number;
}

export interface RankedBecause {
  title: string;
  bookId: number | null;
}

export interface RankedSuggestion {
  book: DiscoverySimilarBook;
  score: number;
  /** The seeds that point at this book, strongest first, three at most. */
  becauseOf: RankedBecause[];
  becauseOfCount: number;
}

interface Tally {
  book: DiscoverySimilarBook;
  total: number;
  sources: Array<{ title: string; bookId: number | null; share: number }>;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Well-rated books rise a little; an average from a handful of ratings is not trusted to say so. */
function qualityFactor(book: DiscoverySimilarBook): number {
  if (book.rating === null || book.ratingsCount === null || book.ratingsCount < FEW_RATINGS) return 0.7;
  return 0.7 + 0.3 * clamp01((book.rating - 3.2) / 1.3);
}

/** The best-known books sit on every list; easing them down leaves room for ones the reader has not met. */
function familiarityFactor(book: DiscoverySimilarBook): number {
  if (book.ratingsCount === null || book.ratingsCount <= WIDELY_KNOWN_RATINGS) return 1;
  return 1 / (1 + 0.35 * Math.log10(book.ratingsCount / WIDELY_KNOWN_RATINGS));
}

/** One seed per work, the heaviest, keeping a link to the library book when any of them has one. */
export function uniqueSeeds(seeds: readonly RankSeed[]): RankSeed[] {
  const byWork = new Map<string, RankSeed>();
  for (const seed of seeds) {
    const existing = byWork.get(seed.workId);
    if (!existing) byWork.set(seed.workId, seed);
    else if (seed.weight > existing.weight) byWork.set(seed.workId, { ...seed, bookId: seed.bookId ?? existing.bookId });
    else if (existing.bookId === null && seed.bookId !== null) byWork.set(seed.workId, { ...existing, bookId: seed.bookId });
  }
  return [...byWork.values()];
}

/**
 * Ranks the books that readers of the seeds also enjoyed. A book gains from every seed that lists
 * it, more from a seed the reader rated well or finished lately and more the higher it stands on
 * that seed's list, so a book several favourites agree on comes first.
 */
export function rankSuggestions(input: RankInput): RankedSuggestion[] {
  const seeds = uniqueSeeds(input.seeds);
  const seedWorkIds = new Set(seeds.map((seed) => seed.workId));
  const tallies = new Map<string, Tally>();

  for (const seed of seeds) {
    seed.items.forEach((book, rank) => {
      if (seedWorkIds.has(book.workId) || input.excludedWorkIds.has(book.workId)) return;
      const share = seed.weight / (1 + rank / RANK_HALF_LIFE);
      const tally = tallies.get(book.workId) ?? { book, total: 0, sources: [] };
      tally.total += share;
      tally.sources.push({ title: seed.title, bookId: seed.bookId, share });
      tallies.set(book.workId, tally);
    });
  }

  const scored = [...tallies.values()]
    .filter((tally) => !input.isRead(tally.book.title, tally.book.author))
    .map((tally) => ({ tally, score: tally.total * qualityFactor(tally.book) * familiarityFactor(tally.book) }))
    .sort((a, b) => b.score - a.score || (b.tally.book.ratingsCount ?? 0) - (a.tally.book.ratingsCount ?? 0));

  const perAuthor = new Map<string, number>();
  const ranked: RankedSuggestion[] = [];
  for (const { tally, score } of scored) {
    if (ranked.length >= input.limit) break;
    const author = tally.book.author ? authorKey(tally.book.author) : '';
    if (author) {
      const shown = perAuthor.get(author) ?? 0;
      if (shown >= MAX_PER_AUTHOR) continue;
      perAuthor.set(author, shown + 1);
    }
    const sources = [...tally.sources].sort((a, b) => b.share - a.share);
    ranked.push({
      book: tally.book,
      score,
      becauseOf: sources.slice(0, BECAUSE_OF_LIMIT).map(({ title, bookId }) => ({ title, bookId })),
      becauseOfCount: sources.length,
    });
  }
  return ranked;
}
