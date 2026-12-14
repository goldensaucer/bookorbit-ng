import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DISCOVERY_SHELF_BOOK_LIMIT, DISCOVERY_SHELF_LIMIT } from '@bookorbit/types';

import type { DiscoverySimilarBook } from '../../db/schema';
import { DiscoveryLibraryService } from './discovery-library.service';
import { DiscoveryShelvesService } from './discovery-shelves.service';
import { DiscoveryService } from './discovery.service';
import { BookIdentityIndex } from './lib/discovery-keys';
import type { DiscoverySeed } from './lib/discovery-seeds';

const repo = {
  findDismissedWorkIds: vi.fn(),
  findUserState: vi.fn(),
  findLookups: vi.fn(),
  findSimilarLists: vi.fn(),
  findGenresByBookIds: vi.fn(),
  findLibraryBooksByTitleOrAuthor: vi.fn(),
};
const profiles = { load: vi.fn() };
const userBookStatus = { findByBookIds: vi.fn() };

const user = { id: 4, isSuperuser: false } as any;
const scope = { userId: 4, libraryIds: [1], contentFilters: undefined };

function makeService() {
  const library = new DiscoveryLibraryService(repo as any, userBookStatus as any);
  const discovery = new DiscoveryService(repo as any, profiles as any, {} as any, {} as any, library);
  return new DiscoveryShelvesService(repo as any, profiles as any, discovery, library);
}

function seed(key: string, extra: Partial<DiscoverySeed> = {}): DiscoverySeed {
  return { key, title: key, author: 'Seed Author', isbn: null, bookId: null, weight: 1, ...extra };
}

function book(workId: string, author = `Author ${workId}`): DiscoverySimilarBook {
  return {
    workId,
    bookId: `b${workId}`,
    title: `Title ${workId}`,
    author,
    imageUrl: null,
    rating: 4.2,
    ratingsCount: 9000,
    pageCount: 320,
    description: null,
  };
}

function list(prefix: string, count: number): DiscoverySimilarBook[] {
  return Array.from({ length: count }, (_, index) => book(`${prefix}${index + 1}`));
}

function profile(seeds: DiscoverySeed[], read: Array<[string, string]> = []) {
  const readIndex = new BookIdentityIndex<true>();
  for (const [title, author] of read) readIndex.add(title, [author], true);
  return { scope, seeds, read: readIndex, wanted: new BookIdentityIndex<true>() };
}

/** Stores a reader list for each seed: seed `x` is Goodreads work `wx`. */
function store(lists: Record<string, DiscoverySimilarBook[]>) {
  const keys = Object.keys(lists);
  repo.findLookups.mockResolvedValue(keys.map((key) => ({ lookupKey: key, workId: `w${key}`, checkedAt: new Date() })));
  repo.findSimilarLists.mockResolvedValue(keys.map((key) => ({ workId: `w${key}`, items: lists[key], fetchedAt: new Date() })));
}

function workIds(shelf: { books: Array<{ workId: string }> }): string[] {
  return shelf.books.map((entry) => entry.workId);
}

describe('DiscoveryShelvesService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.findDismissedWorkIds.mockResolvedValue([]);
    repo.findUserState.mockResolvedValue(null);
    repo.findLookups.mockResolvedValue([]);
    repo.findSimilarLists.mockResolvedValue([]);
    repo.findGenresByBookIds.mockResolvedValue(new Map());
    repo.findLibraryBooksByTitleOrAuthor.mockResolvedValue([]);
    userBookStatus.findByBookIds.mockResolvedValue(new Map());
  });

  it('has no shelves for a reader with nothing finished', async () => {
    profiles.load.mockResolvedValue(profile([]));

    await expect(makeService().getShelves(user)).resolves.toEqual({
      becauseYouRead: [],
      suggestedGenres: [],
      finishedCount: 0,
      lastRefreshedAt: null,
    });
  });

  it('counts finished books and has no shelves before any has been looked up', async () => {
    profiles.load.mockResolvedValue(profile([seed('a'), seed('b')]));
    repo.findUserState.mockResolvedValue({ lastRefreshedAt: new Date('2026-12-01T10:00:00Z'), lastOutcome: 'ok' });

    const shelves = await makeService().getShelves(user);

    expect(shelves).toEqual({ becauseYouRead: [], suggestedGenres: [], finishedCount: 2, lastRefreshedAt: '2026-12-01T10:00:00.000Z' });
  });

  it('gives each finished book a shelf of what its readers also enjoyed, strongest book first', async () => {
    profiles.load.mockResolvedValue(profile([seed('a', { title: 'Dune', bookId: 11, weight: 1.5 }), seed('b', { title: 'Emma' })]));
    store({ a: list('a', 5), b: list('b', 4) });

    const { becauseYouRead } = await makeService().getShelves(user);

    expect(becauseYouRead.map((shelf) => shelf.seed)).toEqual([
      { title: 'Dune', bookId: 11 },
      { title: 'Emma', bookId: null },
    ]);
    expect(workIds(becauseYouRead[0]!)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
    expect(becauseYouRead[1]!.books[0]).toEqual({
      workId: 'b1',
      goodreadsBookId: 'bb1',
      title: 'Title b1',
      author: 'Author b1',
      coverUrl: null,
      rating: 4.2,
      ratingsCount: 9000,
      pageCount: 320,
      description: null,
    });
  });

  it('leaves out what the reader owns, finished or dismissed, and other finished books', async () => {
    profiles.load.mockResolvedValue(profile([seed('a'), seed('b')], [['Title a2', 'Author a2']]));
    store({ a: [...list('a', 7), book('wb')], b: list('b', 4) });
    repo.findDismissedWorkIds.mockResolvedValue(['a3']);
    repo.findLibraryBooksByTitleOrAuthor.mockResolvedValue([{ bookId: 70, title: 'Title a4', subtitle: null, authors: ['Author a4'] }]);
    // Owned but unread still counts as owned: these shelves are for books to go and find.
    userBookStatus.findByBookIds.mockResolvedValue(new Map([[70, { status: 'unread' }]]));

    const { becauseYouRead } = await makeService().getShelves(user);

    expect(workIds(becauseYouRead[0]!)).toEqual(['a1', 'a5', 'a6', 'a7']);
  });

  it('asks once which of all the candidates the library has', async () => {
    profiles.load.mockResolvedValue(profile([seed('a', { bookId: 1 }), seed('b', { bookId: 2 })]));
    store({ a: list('a', 4), b: list('b', 4) });
    repo.findGenresByBookIds.mockResolvedValue(
      new Map([
        [1, ['Crime']],
        [2, ['Crime']],
      ]),
    );

    await makeService().getShelves(user);

    expect(repo.findLibraryBooksByTitleOrAuthor).toHaveBeenCalledTimes(1);
    expect(repo.findGenresByBookIds).toHaveBeenCalledWith([1, 2]);
  });

  it('matches a long list of candidates against the library in batches, missing none of them', async () => {
    const seeds = Array.from({ length: 6 }, (_, index) => seed(`s${index}`, { weight: 10 - index }));
    profiles.load.mockResolvedValue(profile(seeds));
    store(Object.fromEntries(seeds.map((entry, index) => [entry.key, list(`s${index}x`, 40)])));
    // The library has the last candidate of all, which only the last batch asks about.
    repo.findLibraryBooksByTitleOrAuthor.mockImplementation((_scope: unknown, titles: string[]) =>
      Promise.resolve(titles.includes('Title s5x40') ? [{ bookId: 70, title: 'Title s5x40', subtitle: null, authors: ['Author s5x40'] }] : []),
    );

    const { becauseYouRead } = await makeService().getShelves(user);

    expect(repo.findLibraryBooksByTitleOrAuthor).toHaveBeenCalledTimes(3);
    expect(userBookStatus.findByBookIds).toHaveBeenCalledTimes(1);
    expect(becauseYouRead).toHaveLength(6);
    expect(workIds(becauseYouRead[5]!)).toHaveLength(39);
    expect(workIds(becauseYouRead[5]!)).not.toContain('s5x40');
  });

  it('skips a finished book whose shelf would mostly repeat an earlier one', async () => {
    const shared = list('s', 4);
    profiles.load.mockResolvedValue(profile([seed('a', { weight: 3 }), seed('b', { weight: 2 }), seed('c')]));
    store({ a: shared, b: [...shared, book('b1')], c: list('c', 4) });

    const { becauseYouRead } = await makeService().getShelves(user);

    expect(becauseYouRead.map((shelf) => shelf.seed.title)).toEqual(['a', 'c']);
  });

  it('skips a finished book with too few books left to make a shelf', async () => {
    profiles.load.mockResolvedValue(profile([seed('a'), seed('b')]));
    store({ a: list('a', 3), b: list('b', 4) });

    const { becauseYouRead } = await makeService().getShelves(user);

    expect(becauseYouRead.map((shelf) => shelf.seed.title)).toEqual(['b']);
  });

  it('makes one shelf of a book finished in two editions', async () => {
    profiles.load.mockResolvedValue(profile([seed('a', { title: 'Dune' }), seed('a2', { title: 'Dune (Deluxe)', bookId: 9 })]));
    repo.findLookups.mockResolvedValue([
      { lookupKey: 'a', workId: 'wa', checkedAt: new Date() },
      { lookupKey: 'a2', workId: 'wa', checkedAt: new Date() },
    ]);
    repo.findSimilarLists.mockResolvedValue([{ workId: 'wa', items: list('a', 4), fetchedAt: new Date() }]);

    const { becauseYouRead } = await makeService().getShelves(user);

    expect(becauseYouRead.map((shelf) => shelf.seed)).toEqual([{ title: 'Dune', bookId: 9 }]);
  });

  it('groups finished books by the genres the library gives them', async () => {
    profiles.load.mockResolvedValue(
      profile([
        seed('a', { bookId: 1, weight: 2 }),
        seed('b', { bookId: 2, weight: 2 }),
        seed('c', { bookId: 3 }),
        seed('d', { bookId: 4 }),
        seed('e', { bookId: 5 }),
      ]),
    );
    store({ a: list('a', 3), b: list('b', 3), c: list('c', 3), d: list('d', 3), e: list('e', 4) });
    repo.findGenresByBookIds.mockResolvedValue(
      new Map([
        [1, ['Crime']],
        [2, ['Crime']],
        [3, ['Business']],
        [4, ['Business']],
        [5, ['Poetry']],
      ]),
    );

    const { suggestedGenres } = await makeService().getShelves(user);

    expect(suggestedGenres.map((shelf) => shelf.genre)).toEqual(['Crime', 'Business']);
    // Each genre's shelf draws on its own finished books only, the heavier list entries first.
    expect([...workIds(suggestedGenres[0]!)].sort()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2', 'b3']);
    expect([...workIds(suggestedGenres[1]!)].sort()).toEqual(['c1', 'c2', 'c3', 'd1', 'd2', 'd3']);
  });

  it('drops a second name for a genre whose shelf would be the same books', async () => {
    profiles.load.mockResolvedValue(profile([seed('a', { bookId: 1 }), seed('b', { bookId: 2 })]));
    store({ a: list('a', 3), b: list('b', 3) });
    repo.findGenresByBookIds.mockResolvedValue(
      new Map([
        [1, ['Thriller', 'Suspense']],
        [2, ['Thriller', 'Suspense']],
      ]),
    );

    const { suggestedGenres } = await makeService().getShelves(user);

    expect(suggestedGenres.map((shelf) => shelf.genre)).toEqual(['Suspense']);
  });

  it('caps the books on a shelf and the number of shelves', async () => {
    const seeds = Array.from({ length: DISCOVERY_SHELF_LIMIT + 3 }, (_, index) => seed(`s${index}`, { weight: 100 - index }));
    profiles.load.mockResolvedValue(profile(seeds));
    store(Object.fromEntries(seeds.map((entry, index) => [entry.key, list(`s${index}x`, index === 0 ? DISCOVERY_SHELF_BOOK_LIMIT + 20 : 4)])));

    const { becauseYouRead } = await makeService().getShelves(user);

    expect(becauseYouRead).toHaveLength(DISCOVERY_SHELF_LIMIT);
    expect(becauseYouRead[0]!.books).toHaveLength(DISCOVERY_SHELF_BOOK_LIMIT);
  });
});
