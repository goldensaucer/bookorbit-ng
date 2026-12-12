import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DiscoveryRefreshService } from './discovery-refresh.service';
import type { DiscoverySeed } from './lib/discovery-seeds';

const repo = {
  findLookups: vi.fn(),
  saveLookup: vi.fn(),
  findSimilarLists: vi.fn(),
  saveSimilarList: vi.fn(),
  saveUserState: vi.fn(),
};
const profiles = { load: vi.fn() };
const shelves = { sync: vi.fn() };
const goodreads = { findWorkId: vi.fn(), fetchSimilar: vi.fn() };
const providerConfig = { getConfig: vi.fn() };

const user = { id: 4, isSuperuser: false } as any;
const DAY_MS = 24 * 60 * 60 * 1000;

function seed(key: string, extra: Partial<DiscoverySeed> = {}): DiscoverySeed {
  return { key, title: key, author: 'An Author', isbn: null, bookId: null, weight: 1, ...extra };
}

function makeService() {
  return new DiscoveryRefreshService(repo as any, profiles as any, shelves as any, goodreads as any, providerConfig as any);
}

/** The run is not awaited by `start`, so the test waits for it to record how it ended. */
async function runToEnd(service: DiscoveryRefreshService) {
  await service.start(user);
  await vi.waitFor(() => expect(service.status(user.id).running).toBe(false));
}

describe('DiscoveryRefreshService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    providerConfig.getConfig.mockResolvedValue({ goodreads: { enabled: true } });
    shelves.sync.mockResolvedValue(undefined);
    repo.findLookups.mockResolvedValue([]);
    repo.findSimilarLists.mockResolvedValue([]);
    repo.saveUserState.mockResolvedValue(undefined);
  });

  it('is idle for a reader with no run', () => {
    expect(makeService().status(99)).toEqual({ running: false, phase: null, done: 0, total: 0 });
  });

  it('refuses to start while Goodreads is turned off', async () => {
    providerConfig.getConfig.mockResolvedValue({ goodreads: { enabled: false } });
    await expect(makeService().start(user)).rejects.toBeInstanceOf(ConflictException);
    expect(shelves.sync).not.toHaveBeenCalled();
  });

  it('syncs shelves, then looks up each new seed and reads each new list', async () => {
    profiles.load.mockResolvedValue({ seeds: [seed('dune', { isbn: '9780441172719' }), seed('emma')] });
    goodreads.findWorkId.mockResolvedValueOnce({ outcome: 'ok', value: '100' }).mockResolvedValueOnce({ outcome: 'ok', value: null });
    repo.findLookups.mockResolvedValueOnce([]).mockResolvedValueOnce([
      { lookupKey: 'dune', workId: '100', checkedAt: new Date() },
      { lookupKey: 'emma', workId: null, checkedAt: new Date() },
    ]);
    goodreads.fetchSimilar.mockResolvedValue({ outcome: 'ok', value: [{ workId: '200' }] });

    await runToEnd(makeService());

    expect(shelves.sync).toHaveBeenCalledWith(4, expect.any(AbortSignal));
    expect(goodreads.findWorkId).toHaveBeenCalledWith({ title: 'dune', author: 'An Author', isbn: '9780441172719' }, expect.any(AbortSignal));
    expect(repo.saveLookup.mock.calls).toEqual([
      ['dune', '100'],
      ['emma', null],
    ]);
    expect(goodreads.fetchSimilar).toHaveBeenCalledTimes(1);
    expect(repo.saveSimilarList).toHaveBeenCalledWith('100', [{ workId: '200' }]);
    expect(repo.saveUserState).toHaveBeenCalledWith(4, 'ok');
  });

  it('asks only for what is missing or stale', async () => {
    profiles.load.mockResolvedValue({ seeds: [seed('known'), seed('unmatched-lately'), seed('unmatched-long-ago'), seed('stale-list')] });
    const lookups = [
      { lookupKey: 'known', workId: '1', checkedAt: new Date() },
      { lookupKey: 'unmatched-lately', workId: null, checkedAt: new Date(Date.now() - 5 * DAY_MS) },
      { lookupKey: 'unmatched-long-ago', workId: null, checkedAt: new Date(Date.now() - 45 * DAY_MS) },
      { lookupKey: 'stale-list', workId: '2', checkedAt: new Date() },
    ];
    repo.findLookups.mockResolvedValue(lookups);
    goodreads.findWorkId.mockResolvedValue({ outcome: 'ok', value: null });
    repo.findSimilarLists.mockResolvedValue([
      { workId: '1', items: [], fetchedAt: new Date(Date.now() - 10 * DAY_MS) },
      { workId: '2', items: [], fetchedAt: new Date(Date.now() - 120 * DAY_MS) },
    ]);
    goodreads.fetchSimilar.mockResolvedValue({ outcome: 'ok', value: [] });

    await runToEnd(makeService());

    expect(goodreads.findWorkId.mock.calls.map(([query]) => query.title)).toEqual(['unmatched-long-ago']);
    expect(goodreads.fetchSimilar.mock.calls.map(([workId]) => workId)).toEqual(['2']);
  });

  it('takes only the strongest fifty seeds', async () => {
    profiles.load.mockResolvedValue({ seeds: Array.from({ length: 70 }, (_, index) => seed(`book-${index}`)) });
    goodreads.findWorkId.mockResolvedValue({ outcome: 'ok', value: null });

    await runToEnd(makeService());

    expect(goodreads.findWorkId).toHaveBeenCalledTimes(50);
  });

  it('stops at a bot check and keeps what it had read', async () => {
    profiles.load.mockResolvedValue({ seeds: [seed('a'), seed('b'), seed('c')] });
    goodreads.findWorkId.mockResolvedValueOnce({ outcome: 'ok', value: '1' }).mockResolvedValueOnce({ outcome: 'blocked' });

    await runToEnd(makeService());

    expect(goodreads.findWorkId).toHaveBeenCalledTimes(2);
    expect(repo.saveLookup).toHaveBeenCalledTimes(1);
    expect(goodreads.fetchSimilar).not.toHaveBeenCalled();
    expect(repo.saveUserState).toHaveBeenCalledWith(4, 'blocked');
  });

  it('skips a request that failed on its own and carries on', async () => {
    profiles.load.mockResolvedValue({ seeds: [seed('a'), seed('b')] });
    goodreads.findWorkId.mockResolvedValueOnce({ outcome: 'unavailable' }).mockResolvedValueOnce({ outcome: 'ok', value: '2' });

    await runToEnd(makeService());

    expect(repo.saveLookup.mock.calls).toEqual([['b', '2']]);
    expect(repo.saveUserState).toHaveBeenCalledWith(4, 'ok');
  });

  it('records a failed run and frees the reader for the next one', async () => {
    profiles.load.mockRejectedValue(new Error('database is gone'));
    const service = makeService();

    await runToEnd(service);

    expect(repo.saveUserState).toHaveBeenCalledWith(4, 'failed');
    profiles.load.mockResolvedValue({ seeds: [] });
    await runToEnd(service);
    expect(repo.saveUserState).toHaveBeenLastCalledWith(4, 'ok');
  });

  it('reports the run in progress instead of starting a second', async () => {
    let release: () => void = () => undefined;
    shelves.sync.mockReturnValue(new Promise<void>((resolve) => (release = resolve)));
    profiles.load.mockResolvedValue({ seeds: [] });
    const service = makeService();

    const first = await service.start(user);
    const second = await service.start(user);

    expect(first).toEqual({ running: true, phase: 'shelves', done: 0, total: 0 });
    expect(second).toEqual(first);
    expect(shelves.sync).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => expect(service.status(user.id).running).toBe(false));
  });

  it('reports progress through the lookups', async () => {
    profiles.load.mockResolvedValue({ seeds: [seed('a'), seed('b')] });
    let release: (answer: unknown) => void = () => undefined;
    goodreads.findWorkId.mockResolvedValueOnce({ outcome: 'ok', value: null }).mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    const service = makeService();

    await service.start(user);
    await vi.waitFor(() => expect(service.status(user.id)).toEqual({ running: true, phase: 'lookups', done: 1, total: 2 }));
    release({ outcome: 'ok', value: null });
    await vi.waitFor(() => expect(service.status(user.id).running).toBe(false));
  });
});
