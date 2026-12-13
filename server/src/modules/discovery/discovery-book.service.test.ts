import { ConflictException, HttpException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiscoverySimilarBook } from '../../db/schema';
import { DiscoveryBookService } from './discovery-book.service';
import { DiscoveryLibraryService } from './discovery-library.service';
import { BookIdentityIndex } from './lib/discovery-keys';

const repo = {
  findBookForLookup: vi.fn(),
  findLookups: vi.fn(),
  findSimilarLists: vi.fn(),
  findDismissedWorkIds: vi.fn(),
  findLibraryBooksByTitleOrAuthor: vi.fn(),
  saveLookup: vi.fn(),
  saveSimilarList: vi.fn(),
};
const profiles = { load: vi.fn(), scopeFor: vi.fn() };
const goodreads = { findWorkId: vi.fn(), fetchSimilar: vi.fn() };
const refresh = { goodreadsEnabled: vi.fn() };
const userBookStatus = { findByBookIds: vi.fn() };

const user = { id: 4, isSuperuser: false } as any;
const scope = { userId: 4, libraryIds: [1], contentFilters: undefined };
const KEY = 'dune|frank herbert';
const NOW = new Date();
const LONG_AGO = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);

function makeService() {
  return new DiscoveryBookService(
    repo as any,
    profiles as any,
    new DiscoveryLibraryService(repo as any, userBookStatus as any),
    goodreads as any,
    refresh as any,
  );
}

function book(workId: string, title: string, author: string): DiscoverySimilarBook {
  return { workId, bookId: `b${workId}`, title, author, imageUrl: null, rating: 4.1, ratingsCount: 5000, pageCount: 300, description: 'About it.' };
}

function profile(read: Array<[string, string]> = []) {
  const readIndex = new BookIdentityIndex<true>();
  for (const [title, author] of read) readIndex.add(title, [author], true);
  return { scope, seeds: [], read: readIndex, wanted: new BookIdentityIndex<true>() };
}

const LIST = [book('1', 'Hyperion', 'Dan Simmons'), book('2', 'Foundation', 'Isaac Asimov'), book('3', 'Neuromancer', 'William Gibson')];

describe('DiscoveryBookService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    profiles.load.mockResolvedValue(profile());
    profiles.scopeFor.mockResolvedValue(scope);
    repo.findBookForLookup.mockResolvedValue({ title: 'Dune', authors: ['Frank Herbert', 'Someone Else'], isbn: '9780441172719' });
    repo.findLookups.mockResolvedValue([]);
    repo.findSimilarLists.mockResolvedValue([]);
    repo.findDismissedWorkIds.mockResolvedValue([]);
    repo.findLibraryBooksByTitleOrAuthor.mockResolvedValue([]);
    refresh.goodreadsEnabled.mockResolvedValue(true);
    userBookStatus.findByBookIds.mockResolvedValue(new Map());
  });

  describe('getSimilar', () => {
    it('is not found for a book the viewer cannot open', async () => {
      repo.findBookForLookup.mockResolvedValue(null);

      await expect(makeService().getSimilar(user, 9)).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.findBookForLookup).toHaveBeenCalledWith(scope, 9);
    });

    it('says a book has not been asked about, without asking', async () => {
      await expect(makeService().getSimilar(user, 9)).resolves.toEqual({ state: 'not_fetched', canFetch: true, books: [] });
      expect(repo.findLookups).toHaveBeenCalledWith([KEY]);
      expect(goodreads.findWorkId).not.toHaveBeenCalled();
    });

    it('leaves the reading history alone for a book with no list to filter', async () => {
      await makeService().getSimilar(user, 9);

      expect(profiles.scopeFor).toHaveBeenCalledWith(user);
      expect(profiles.load).not.toHaveBeenCalled();
      expect(repo.findDismissedWorkIds).not.toHaveBeenCalled();
    });

    it('says so when Goodreads recently had no such book, and offers to ask again once that is old', async () => {
      repo.findLookups.mockResolvedValue([{ lookupKey: KEY, workId: null, checkedAt: NOW }]);
      await expect(makeService().getSimilar(user, 9)).resolves.toMatchObject({ state: 'unmatched', books: [] });

      repo.findLookups.mockResolvedValue([{ lookupKey: KEY, workId: null, checkedAt: LONG_AGO }]);
      await expect(makeService().getSimilar(user, 9)).resolves.toMatchObject({ state: 'not_fetched' });
    });

    it('is unmatched for a book with no title to ask with', async () => {
      repo.findBookForLookup.mockResolvedValue({ title: '  ', authors: [], isbn: null });

      await expect(makeService().getSimilar(user, 9)).resolves.toMatchObject({ state: 'unmatched' });
      expect(repo.findLookups).not.toHaveBeenCalled();
    });

    it('waits for the list when only the work is known', async () => {
      repo.findLookups.mockResolvedValue([{ lookupKey: KEY, workId: '77', checkedAt: NOW }]);

      await expect(makeService().getSimilar(user, 9)).resolves.toMatchObject({ state: 'not_fetched' });
      expect(repo.findSimilarLists).toHaveBeenCalledWith(['77']);
    });

    it('lists what the viewer does not have, has not finished and has not dismissed', async () => {
      repo.findLookups.mockResolvedValue([{ lookupKey: KEY, workId: '77', checkedAt: NOW }]);
      repo.findSimilarLists.mockResolvedValue([{ workId: '77', items: [...LIST, book('4', 'Snow Crash', 'Neal Stephenson')], fetchedAt: NOW }]);
      repo.findDismissedWorkIds.mockResolvedValue(['2']);
      profiles.load.mockResolvedValue(profile([['Neuromancer', 'William Gibson']]));
      repo.findLibraryBooksByTitleOrAuthor.mockResolvedValue([{ bookId: 31, title: 'Snow Crash', subtitle: null, authors: ['Neal Stephenson'] }]);

      const result = await makeService().getSimilar(user, 9);

      expect(result.state).toBe('ready');
      expect(result.books).toEqual([
        {
          workId: '1',
          goodreadsBookId: 'b1',
          title: 'Hyperion',
          author: 'Dan Simmons',
          coverUrl: null,
          rating: 4.1,
          ratingsCount: 5000,
          pageCount: 300,
          description: 'About it.',
        },
      ]);
    });

    it('still shows a stored list while Goodreads is turned off', async () => {
      refresh.goodreadsEnabled.mockResolvedValue(false);
      repo.findLookups.mockResolvedValue([{ lookupKey: KEY, workId: '77', checkedAt: NOW }]);
      repo.findSimilarLists.mockResolvedValue([{ workId: '77', items: LIST, fetchedAt: NOW }]);

      const result = await makeService().getSimilar(user, 9);

      expect(result).toMatchObject({ state: 'ready', canFetch: false });
      expect(result.books).toHaveLength(3);
    });
  });

  describe('fetchSimilar', () => {
    it('refuses while Goodreads is turned off', async () => {
      refresh.goodreadsEnabled.mockResolvedValue(false);

      await expect(makeService().fetchSimilar(user, 9)).rejects.toBeInstanceOf(ConflictException);
      expect(goodreads.findWorkId).not.toHaveBeenCalled();
    });

    it('looks the book up by its first author, reads its list and stores both', async () => {
      goodreads.findWorkId.mockResolvedValue({ outcome: 'ok', value: '77' });
      goodreads.fetchSimilar.mockResolvedValue({ outcome: 'ok', value: LIST });
      repo.saveSimilarList.mockImplementation(() => {
        repo.findLookups.mockResolvedValue([{ lookupKey: KEY, workId: '77', checkedAt: NOW }]);
        repo.findSimilarLists.mockResolvedValue([{ workId: '77', items: LIST, fetchedAt: NOW }]);
        return Promise.resolve();
      });

      const result = await makeService().fetchSimilar(user, 9);

      expect(goodreads.findWorkId).toHaveBeenCalledWith({ title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719' });
      expect(repo.saveLookup).toHaveBeenCalledWith(KEY, '77');
      expect(goodreads.fetchSimilar).toHaveBeenCalledWith('77');
      expect(repo.saveSimilarList).toHaveBeenCalledWith('77', LIST);
      expect(result.state).toBe('ready');
      expect(result.books.map((entry) => entry.title)).toEqual(['Hyperion', 'Foundation', 'Neuromancer']);
    });

    it('remembers that Goodreads has no such book', async () => {
      goodreads.findWorkId.mockResolvedValue({ outcome: 'ok', value: null });
      repo.saveLookup.mockImplementation(() => {
        repo.findLookups.mockResolvedValue([{ lookupKey: KEY, workId: null, checkedAt: NOW }]);
        return Promise.resolve();
      });

      await expect(makeService().fetchSimilar(user, 9)).resolves.toMatchObject({ state: 'unmatched', books: [] });
      expect(repo.saveLookup).toHaveBeenCalledWith(KEY, null);
      expect(goodreads.fetchSimilar).not.toHaveBeenCalled();
    });

    it('asks for nothing that is already stored', async () => {
      repo.findLookups.mockResolvedValue([{ lookupKey: KEY, workId: '77', checkedAt: NOW }]);
      repo.findSimilarLists.mockResolvedValue([{ workId: '77', items: LIST, fetchedAt: NOW }]);

      await expect(makeService().fetchSimilar(user, 9)).resolves.toMatchObject({ state: 'ready' });
      expect(goodreads.findWorkId).not.toHaveBeenCalled();
      expect(goodreads.fetchSimilar).not.toHaveBeenCalled();
    });

    it.each(['blocked', 'unavailable'])('fails without storing anything when Goodreads is %s', async (outcome) => {
      goodreads.findWorkId.mockResolvedValue({ outcome });

      await expect(makeService().fetchSimilar(user, 9)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(repo.saveLookup).not.toHaveBeenCalled();
    });

    it('keeps the work it found when the list cannot be read', async () => {
      goodreads.findWorkId.mockResolvedValue({ outcome: 'ok', value: '77' });
      goodreads.fetchSimilar.mockResolvedValue({ outcome: 'blocked' });

      await expect(makeService().fetchSimilar(user, 9)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(repo.saveLookup).toHaveBeenCalledWith(KEY, '77');
      expect(repo.saveSimilarList).not.toHaveBeenCalled();
    });

    it('asks Goodreads once when two readers open the same book together', async () => {
      let release: (value: unknown) => void = () => undefined;
      goodreads.findWorkId.mockReturnValue(new Promise((resolve) => (release = resolve)));
      const service = makeService();

      const first = service.fetchSimilar(user, 9);
      const second = service.fetchSimilar({ id: 5, isSuperuser: false } as any, 9);
      await vi.waitFor(() => expect(goodreads.findWorkId).toHaveBeenCalled());
      release({ outcome: 'ok', value: null });
      await Promise.all([first, second]);

      expect(goodreads.findWorkId).toHaveBeenCalledTimes(1);
    });

    it('turns a ninth book away while eight are being looked up', async () => {
      goodreads.findWorkId.mockReturnValue(new Promise(() => undefined));
      const service = makeService();
      for (let index = 0; index < 8; index++) {
        repo.findBookForLookup.mockResolvedValueOnce({ title: `Book ${index}`, authors: ['An Author'], isbn: null });
        void service.fetchSimilar(user, index);
      }
      await vi.waitFor(() => expect(goodreads.findWorkId).toHaveBeenCalledTimes(8));
      repo.findBookForLookup.mockResolvedValueOnce({ title: 'One Too Many', authors: ['An Author'], isbn: null });

      const refused = await service.fetchSimilar(user, 99).catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(HttpException);
      expect((refused as HttpException).getStatus()).toBe(429);
    });
  });
});
