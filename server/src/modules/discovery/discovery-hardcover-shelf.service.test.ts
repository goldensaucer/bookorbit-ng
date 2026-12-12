import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DiscoveryHardcoverShelfService, toShelfEntry, type HardcoverShelfBook } from './discovery-hardcover-shelf.service';

const settings = { getTokenForUser: vi.fn() };
const client = { query: vi.fn() };
const repo = { replaceShelfEntries: vi.fn() };

function makeService() {
  return new DiscoveryHardcoverShelfService(settings as any, client as any, repo as any);
}

function shelfBook(bookId: number, extra: Partial<HardcoverShelfBook> = {}): HardcoverShelfBook {
  return {
    book_id: bookId,
    status_id: 3,
    rating: 4.5,
    last_read_date: '2025-03-02',
    book: { title: `Book ${bookId}`, cached_contributors: [{ author: { name: 'An Author' }, contribution: null }] },
    ...extra,
  };
}

describe('toShelfEntry', () => {
  it('maps a finished book', () => {
    expect(toShelfEntry(shelfBook(7))).toEqual({
      externalId: '7',
      shelf: 'read',
      title: 'Book 7',
      author: 'An Author',
      rating: 4.5,
      finishedOn: '2025-03-02',
    });
  });

  it('maps a wanted book without a finish date', () => {
    expect(toShelfEntry(shelfBook(7, { status_id: 1, rating: null }))).toMatchObject({ shelf: 'want', rating: null, finishedOn: null });
  });

  it('reads a contributor listed by name alone and ignores a malformed date', () => {
    const entry = toShelfEntry(shelfBook(7, { last_read_date: 'soon', book: { title: 'T', cached_contributors: [{ name: 'Plain Name' }] } }));
    expect(entry).toMatchObject({ author: 'Plain Name', finishedOn: null });
  });

  it('drops other shelves and books without a title', () => {
    expect(toShelfEntry(shelfBook(7, { status_id: 2 }))).toBeNull();
    expect(toShelfEntry(shelfBook(7, { book: { title: '  ' } }))).toBeNull();
    expect(toShelfEntry(shelfBook(7, { book: null }))).toBeNull();
  });
});

describe('DiscoveryHardcoverShelfService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reports whether the reader has a usable Hardcover token', async () => {
    settings.getTokenForUser.mockResolvedValueOnce('token').mockResolvedValueOnce(null);
    expect(await makeService().isConnected(1)).toBe(true);
    expect(await makeService().isConnected(1)).toBe(false);
  });

  it('clears stored shelves for a reader who is not connected, without calling Hardcover', async () => {
    settings.getTokenForUser.mockResolvedValue(null);
    await makeService().sync(1);
    expect(client.query).not.toHaveBeenCalled();
    expect(repo.replaceShelfEntries).toHaveBeenCalledWith(1, 'hardcover', []);
  });

  it('pages through both shelves and stores what it read', async () => {
    settings.getTokenForUser.mockResolvedValue('token');
    const firstPage = Array.from({ length: 100 }, (_, index) => shelfBook(index + 1));
    client.query
      .mockResolvedValueOnce({ me: [{ user_books: firstPage }] })
      .mockResolvedValueOnce({ me: [{ user_books: [shelfBook(500, { status_id: 1 })] }] });

    await makeService().sync(1);

    expect(client.query).toHaveBeenCalledTimes(2);
    expect(client.query.mock.calls[0]![3]).toEqual({ limit: 100, offset: 0, statuses: [1, 3] });
    expect(client.query.mock.calls[1]![3]).toMatchObject({ offset: 100 });
    const stored = repo.replaceShelfEntries.mock.calls[0]![2];
    expect(stored).toHaveLength(101);
    expect(stored[100]).toMatchObject({ externalId: '500', shelf: 'want' });
  });

  it('keeps what was stored when Hardcover fails', async () => {
    settings.getTokenForUser.mockResolvedValue('token');
    client.query.mockRejectedValue(new Error('Hardcover API error: 500'));
    await expect(makeService().sync(1)).resolves.toBeUndefined();
    expect(repo.replaceShelfEntries).not.toHaveBeenCalled();
  });
});
