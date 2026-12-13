import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiscoverySimilarBook } from '../../db/schema';
import { DiscoveryLibraryService } from './discovery-library.service';
import { DiscoveryService } from './discovery.service';
import { BookIdentityIndex } from './lib/discovery-keys';
import type { DiscoverySeed } from './lib/discovery-seeds';

const repo = {
  findDismissedWorkIds: vi.fn(),
  findUserState: vi.fn(),
  findLookups: vi.fn(),
  findSimilarLists: vi.fn(),
  findLibraryBooksByTitleOrAuthor: vi.fn(),
  addDismissal: vi.fn(),
  removeDismissal: vi.fn(),
  clearDismissals: vi.fn(),
};
const profiles = { load: vi.fn() };
const refresh = { goodreadsEnabled: vi.fn(), status: vi.fn() };
const shelves = { isConnected: vi.fn() };
const userBookStatus = { findByBookIds: vi.fn() };

const user = { id: 4, isSuperuser: false } as any;
const scope = { userId: 4, libraryIds: [1], contentFilters: undefined };

function makeService() {
  return new DiscoveryService(
    repo as any,
    profiles as any,
    refresh as any,
    shelves as any,
    new DiscoveryLibraryService(repo as any, userBookStatus as any),
  );
}

function seed(key: string, extra: Partial<DiscoverySeed> = {}): DiscoverySeed {
  return { key, title: key, author: 'Seed Author', isbn: null, bookId: null, weight: 1, ...extra };
}

function book(workId: string, title: string, author: string): DiscoverySimilarBook {
  return { workId, bookId: `b${workId}`, title, author, imageUrl: null, rating: 4.2, ratingsCount: 9000, pageCount: 320, description: 'About it.' };
}

function profile(seeds: DiscoverySeed[], read: Array<[string, string]> = [], wanted: Array<[string, string]> = []) {
  const readIndex = new BookIdentityIndex<true>();
  for (const [title, author] of read) readIndex.add(title, [author], true);
  const wantedIndex = new BookIdentityIndex<true>();
  for (const [title, author] of wanted) wantedIndex.add(title, [author], true);
  return { scope, seeds, read: readIndex, wanted: wantedIndex };
}

describe('DiscoveryService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.findDismissedWorkIds.mockResolvedValue([]);
    repo.findUserState.mockResolvedValue(null);
    repo.findLookups.mockResolvedValue([]);
    repo.findSimilarLists.mockResolvedValue([]);
    repo.findLibraryBooksByTitleOrAuthor.mockResolvedValue([]);
    refresh.goodreadsEnabled.mockResolvedValue(true);
    refresh.status.mockReturnValue({ running: false, phase: null, done: 0, total: 0 });
    shelves.isConnected.mockResolvedValue(false);
    userBookStatus.findByBookIds.mockResolvedValue(new Map());
  });

  it('is empty and unrefreshed for a reader with nothing finished', async () => {
    profiles.load.mockResolvedValue(profile([]));

    const overview = await makeService().getOverview(user);

    expect(overview).toEqual({
      suggestions: [],
      seeds: { total: 0, used: 0, pending: 0, unmatched: 0 },
      lastRefreshedAt: null,
      lastOutcome: null,
      run: { running: false, phase: null, done: 0, total: 0 },
      goodreadsEnabled: true,
      hardcover: 'not_connected',
      dismissedCount: 0,
    });
    expect(repo.findLibraryBooksByTitleOrAuthor).not.toHaveBeenCalled();
  });

  it('counts seeds by how far a refresh has got with them', async () => {
    profiles.load.mockResolvedValue(profile([seed('listed'), seed('no-list-yet'), seed('unmatched'), seed('never-looked-up')]));
    repo.findLookups.mockResolvedValue([
      { lookupKey: 'listed', workId: '1' },
      { lookupKey: 'no-list-yet', workId: '2' },
      { lookupKey: 'unmatched', workId: null },
    ]);
    repo.findSimilarLists.mockResolvedValue([{ workId: '1', items: [book('10', 'Suggested', 'Writer')] }]);

    const overview = await makeService().getOverview(user);

    expect(overview.seeds).toEqual({ total: 4, used: 1, pending: 2, unmatched: 1 });
    expect(overview.suggestions.map((suggestion) => suggestion.title)).toEqual(['Suggested']);
  });

  it('describes a suggestion with the finished books behind it', async () => {
    profiles.load.mockResolvedValue(profile([seed('dune', { title: 'Dune', bookId: 31 })]));
    repo.findLookups.mockResolvedValue([{ lookupKey: 'dune', workId: '1' }]);
    repo.findSimilarLists.mockResolvedValue([{ workId: '1', items: [book('10', 'Hyperion', 'Dan Simmons')] }]);

    const [suggestion] = (await makeService().getOverview(user)).suggestions;

    expect(suggestion).toEqual({
      workId: '10',
      goodreadsBookId: 'b10',
      title: 'Hyperion',
      author: 'Dan Simmons',
      coverUrl: null,
      rating: 4.2,
      ratingsCount: 9000,
      pageCount: 320,
      description: 'About it.',
      becauseOf: [{ title: 'Dune', bookId: 31 }],
      becauseOfCount: 1,
      libraryBook: null,
      onHardcoverWantToRead: false,
    });
  });

  it('leaves out dismissed works and books already finished, in the library or on Hardcover', async () => {
    profiles.load.mockResolvedValue(profile([seed('dune')], [['Hyperion', 'Dan Simmons']]));
    repo.findDismissedWorkIds.mockResolvedValue(['11']);
    repo.findLookups.mockResolvedValue([{ lookupKey: 'dune', workId: '1' }]);
    repo.findSimilarLists.mockResolvedValue([
      { workId: '1', items: [book('10', 'Hyperion', 'Dan Simmons'), book('11', 'Dismissed', 'A'), book('12', 'Neuromancer', 'William Gibson')] },
    ]);

    const overview = await makeService().getOverview(user);

    expect(overview.suggestions.map((suggestion) => suggestion.title)).toEqual(['Neuromancer']);
    expect(overview.dismissedCount).toBe(1);
  });

  it('marks a suggestion the viewer owns, and one on their Hardcover want-to-read shelf', async () => {
    profiles.load.mockResolvedValue(profile([seed('dune')], [], [['Neuromancer', 'William Gibson']]));
    repo.findLookups.mockResolvedValue([{ lookupKey: 'dune', workId: '1' }]);
    repo.findSimilarLists.mockResolvedValue([
      { workId: '1', items: [book('10', 'Hyperion (Hyperion Cantos, #1)', 'Dan Simmons'), book('12', 'Neuromancer', 'William Gibson')] },
    ]);
    repo.findLibraryBooksByTitleOrAuthor.mockResolvedValue([
      { bookId: 77, title: 'Hyperion', subtitle: null, authors: ['Dan Simmons'] },
      { bookId: 78, title: 'The Fall of Hyperion', subtitle: null, authors: ['Dan Simmons'] },
    ]);
    userBookStatus.findByBookIds.mockResolvedValue(new Map([[77, { status: 'want_to_read' }]]));

    const overview = await makeService().getOverview(user);

    expect(repo.findLibraryBooksByTitleOrAuthor).toHaveBeenCalledWith(
      scope,
      ['Hyperion (Hyperion Cantos, #1)', 'Neuromancer'],
      ['Dan Simmons', 'William Gibson'],
      expect.any(Number),
    );
    expect(userBookStatus.findByBookIds).toHaveBeenCalledWith(4, [77]);
    expect(overview.suggestions.map((suggestion) => [suggestion.title, suggestion.libraryBook, suggestion.onHardcoverWantToRead])).toEqual([
      ['Hyperion (Hyperion Cantos, #1)', { id: 77, readStatus: 'want_to_read' }, false],
      ['Neuromancer', null, true],
    ]);
  });

  it('matches a library book through its subtitle and drops one the viewer has marked read', async () => {
    profiles.load.mockResolvedValue(profile([seed('dune')]));
    repo.findLookups.mockResolvedValue([{ lookupKey: 'dune', workId: '1' }]);
    repo.findSimilarLists.mockResolvedValue([
      { workId: '1', items: [book('10', 'Educated: A Memoir', 'Tara Westover'), book('12', 'Neuromancer', 'William Gibson')] },
    ]);
    repo.findLibraryBooksByTitleOrAuthor.mockResolvedValue([
      { bookId: 5, title: 'Educated', subtitle: 'A Memoir', authors: ['Tara Westover'] },
      { bookId: 6, title: 'Neuromancer', subtitle: null, authors: ['William Gibson'] },
    ]);
    userBookStatus.findByBookIds.mockResolvedValue(new Map([[6, { status: 'read' }]]));

    const overview = await makeService().getOverview(user);

    expect(overview.suggestions.map((suggestion) => [suggestion.title, suggestion.libraryBook?.id])).toEqual([['Educated: A Memoir', 5]]);
  });

  it('reports the last refresh, a run in progress and the sources', async () => {
    profiles.load.mockResolvedValue(profile([]));
    repo.findUserState.mockResolvedValue({ userId: 4, lastRefreshedAt: new Date('2026-12-01T10:00:00Z'), lastOutcome: 'blocked' });
    refresh.status.mockReturnValue({ running: true, phase: 'lists', done: 3, total: 9 });
    refresh.goodreadsEnabled.mockResolvedValue(false);
    shelves.isConnected.mockResolvedValue(true);

    const overview = await makeService().getOverview(user);

    expect(overview).toMatchObject({
      lastRefreshedAt: '2026-12-01T10:00:00.000Z',
      lastOutcome: 'blocked',
      run: { running: true, phase: 'lists', done: 3, total: 9 },
      goodreadsEnabled: false,
      hardcover: 'connected',
    });
  });

  it('dismisses and restores for the given reader only', async () => {
    const service = makeService();
    await service.dismiss(4, { workId: '10', title: 'Hyperion' });
    await service.restore(4, '10');
    await service.restoreAll(4);
    expect(repo.addDismissal).toHaveBeenCalledWith(4, '10', 'Hyperion');
    expect(repo.removeDismissal).toHaveBeenCalledWith(4, '10');
    expect(repo.clearDismissals).toHaveBeenCalledWith(4);
  });
});
