import type { RankSeed } from './discovery-rank';

/** Fewer books than this do not make a shelf worth a row of its own. */
const MIN_SHELF_BOOKS = 4;
/** A shelf sharing more of its books than this with the ones before it mostly repeats them. */
const MAX_SHARED_SHARE = 0.5;
/** One finished book in a genre is that book's own shelf, not a taste for the genre. */
const MIN_GENRE_SEEDS = 2;
/** A genre on more of the reader's finished books than this does not tell their tastes apart. */
const BROAD_GENRE_SHARE = 0.6;

/** The finished books a reader has in one genre. */
export interface GenreSeeds {
  genre: string;
  seeds: RankSeed[];
}

interface GenreGroup extends GenreSeeds {
  weight: number;
  broad: boolean;
}

function genreKey(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * The genres a reader finishes books in, the most telling first: the ones more of their well-rated
 * and recent reads carry. A genre nearly every finished book carries, such as "Fiction" for a
 * reader of novels, comes after the ones that divide their reading. Genres are the library's own,
 * so a finished book that is not in the library counts for none.
 */
export function groupSeedsByGenre(seeds: readonly RankSeed[], genresByBookId: ReadonlyMap<number, readonly string[]>): GenreSeeds[] {
  const groups = new Map<string, GenreGroup>();
  let tagged = 0;

  for (const seed of seeds) {
    const names = seed.bookId === null ? [] : (genresByBookId.get(seed.bookId) ?? []);
    const keys = new Set<string>();
    for (const name of names) {
      const key = genreKey(name);
      if (!key || keys.has(key)) continue;
      keys.add(key);
      const group = groups.get(key) ?? { genre: name.trim(), seeds: [], weight: 0, broad: false };
      group.seeds.push(seed);
      group.weight += seed.weight;
      groups.set(key, group);
    }
    if (keys.size > 0) tagged++;
  }

  return [...groups.values()]
    .filter((group) => group.seeds.length >= MIN_GENRE_SEEDS)
    .map((group) => ({ ...group, broad: group.seeds.length > tagged * BROAD_GENRE_SHARE }))
    .sort((a, b) => Number(a.broad) - Number(b.broad) || b.weight - a.weight || b.seeds.length - a.seeds.length || a.genre.localeCompare(b.genre))
    .map(({ genre, seeds: members }) => ({ genre, seeds: members }));
}

/**
 * The first shelves, in the order given, that have enough books and are not mostly made of books
 * already on a shelf chosen before them.
 */
export function pickDistinctShelves<T extends { books: ReadonlyArray<{ workId: string }> }>(candidates: readonly T[], limit: number): T[] {
  const shown = new Set<string>();
  const chosen: T[] = [];
  for (const candidate of candidates) {
    if (chosen.length >= limit) break;
    if (candidate.books.length < MIN_SHELF_BOOKS) continue;
    const shared = candidate.books.filter((book) => shown.has(book.workId)).length;
    if (shared > candidate.books.length * MAX_SHARED_SHARE) continue;
    chosen.push(candidate);
    for (const book of candidate.books) shown.add(book.workId);
  }
  return chosen;
}
