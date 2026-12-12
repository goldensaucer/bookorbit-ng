import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchWithThrottle } from '../metadata-fetch/fetch-with-throttle';
import { GoodreadsSimilarClient, type WorkLookupQuery } from './goodreads-similar.client';
import type { GoodreadsBookSummary } from './lib/goodreads-book-summary';

vi.mock('../metadata-fetch/fetch-with-throttle', () => ({ fetchWithThrottle: vi.fn() }));

const fetchMock = vi.mocked(fetchWithThrottle);

function answerSearches(answers: Record<string, GoodreadsBookSummary[]>): void {
  fetchMock.mockImplementation((url) => {
    const asked = new URL(String(url)).searchParams.get('q') ?? '';
    return Promise.resolve(new Response(JSON.stringify(answers[asked] ?? []), { status: 200 }));
  });
}

function searchesAsked(): string[] {
  return fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('q') ?? '');
}

async function findWorkId(query: WorkLookupQuery) {
  const pending = new GoodreadsSimilarClient().findWorkId(query);
  await vi.runAllTimersAsync();
  return pending;
}

describe('GoodreadsSimilarClient.findWorkId', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops at the first search that names the book', async () => {
    answerSearches({ Dune: [{ workId: '3634639', bookTitleBare: 'Dune', author: { name: 'Frank Herbert' }, ratingsCount: 1_500_000 }] });

    await expect(findWorkId({ title: 'Dune', author: 'Frank Herbert', isbn: null })).resolves.toEqual({ outcome: 'ok', value: '3634639' });
    expect(searchesAsked()).toEqual(['Dune']);
  });

  it('asks for the short title when the long one finds only other books', async () => {
    answerSearches({
      'Hellbent--An Orphan X Novel': [
        { workId: '156563282', bookTitleBare: 'Orphan X Series 1-5 by Gregg Hurwitz', author: { name: 'Gregg Hurwitz' }, ratingsCount: 28 },
        { workId: '308373194', bookTitleBare: 'Hellbent: An Orphan X Novel', author: { name: 'Unknown Author' }, ratingsCount: 0 },
      ],
      'Hellbent Gregg Hurwitz': [
        { workId: '56227588', bookTitleBare: 'Hellbent', title: 'Hellbent (Orphan X, #3)', author: { name: 'Gregg Hurwitz' }, ratingsCount: 26_874 },
        { workId: '67068892', bookTitleBare: 'Orphan X: The Nowhere Man / Orphan X / Hellbent', author: { name: 'Gregg Hurwitz' }, ratingsCount: 62 },
      ],
    });

    const answer = await findWorkId({ title: 'Hellbent--An Orphan X Novel', author: 'Gregg Hurwitz', isbn: null });

    expect(answer).toEqual({ outcome: 'ok', value: '56227588' });
    expect(searchesAsked()).toEqual(['Hellbent--An Orphan X Novel', 'Hellbent--An Orphan X Novel Gregg Hurwitz', 'Hellbent Gregg Hurwitz']);
  });

  it('does not ask twice for a title that has no subtitle', async () => {
    answerSearches({});

    await expect(findWorkId({ title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719' })).resolves.toEqual({ outcome: 'ok', value: null });
    expect(searchesAsked()).toEqual(['9780441172719', 'Dune', 'Dune Frank Herbert']);
  });

  it('stops asking once Goodreads refuses', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 403 }));

    await expect(findWorkId({ title: 'Dune: A Novel', author: 'Frank Herbert', isbn: null })).resolves.toEqual({ outcome: 'blocked' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
