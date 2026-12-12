import { describe, expect, it } from 'vitest';

import type { DiscoverySimilarBook } from '../../../db/schema';
import { rankSuggestions, type RankInput, type RankSeed } from './discovery-rank';

function book(workId: string, extra: Partial<DiscoverySimilarBook> = {}): DiscoverySimilarBook {
  return {
    workId,
    bookId: `b${workId}`,
    title: `Book ${workId}`,
    author: `Author ${workId}`,
    imageUrl: null,
    rating: 4,
    ratingsCount: 20_000,
    pageCount: 300,
    description: null,
    ...extra,
  };
}

function seed(workId: string, items: DiscoverySimilarBook[], extra: Partial<RankSeed> = {}): RankSeed {
  return { workId, title: `Seed ${workId}`, bookId: null, weight: 1, items, ...extra };
}

function rank(seeds: RankSeed[], extra: Partial<RankInput> = {}) {
  return rankSuggestions({ seeds, excludedWorkIds: new Set(), isRead: () => false, limit: 50, ...extra });
}

describe('rankSuggestions', () => {
  it('puts a book several seeds agree on ahead of one seed’s top pick', () => {
    const ranked = rank([seed('s1', [book('a'), book('shared')]), seed('s2', [book('b'), book('shared')])]);
    expect(ranked[0]!.book.workId).toBe('shared');
    expect(ranked[0]!.becauseOfCount).toBe(2);
  });

  it('counts earlier list entries for more', () => {
    const ranked = rank([seed('s1', [book('first'), book('second'), book('third')])]);
    expect(ranked.map((entry) => entry.book.workId)).toEqual(['first', 'second', 'third']);
  });

  it('lets a heavier seed outweigh a lighter one', () => {
    const ranked = rank([seed('light', [book('a')], { weight: 0.5 }), seed('heavy', [book('b')], { weight: 1.5 })]);
    expect(ranked.map((entry) => entry.book.workId)).toEqual(['b', 'a']);
  });

  it('names the strongest seeds first, three at most', () => {
    const seeds = ['s1', 's2', 's3', 's4'].map((id, index) => seed(id, [book('x')], { weight: 1 + index }));
    const [entry] = rank(seeds);
    expect(entry!.becauseOf.map((because) => because.title)).toEqual(['Seed s4', 'Seed s3', 'Seed s2']);
    expect(entry!.becauseOfCount).toBe(4);
  });

  it('never suggests a seed, a dismissed work or a book already read', () => {
    const ranked = rank([seed('s1', [book('s2'), book('gone'), book('read'), book('ok')]), seed('s2', [book('s1')])], {
      excludedWorkIds: new Set(['gone']),
      isRead: (title) => title === 'Book read',
    });
    expect(ranked.map((entry) => entry.book.workId)).toEqual(['ok']);
  });

  it('counts one work once when two seeds resolve to it, keeping the library link', () => {
    const ranked = rank([seed('s1', [book('a')], { bookId: 9, weight: 0.8 }), seed('s1', [book('a')], { weight: 1.2, title: 'Same Book Again' })]);
    expect(ranked).toHaveLength(1);
    expect(ranked[0]!.becauseOf).toEqual([{ title: 'Same Book Again', bookId: 9 }]);
  });

  it('prefers the better rated of two equally placed books and distrusts a handful of ratings', () => {
    const ranked = rank([
      seed('s1', [book('plain', { rating: 3.4 })]),
      seed('s2', [book('loved', { rating: 4.5 })]),
      seed('s3', [book('unproven', { rating: 5, ratingsCount: 12 })]),
    ]);
    expect(ranked.map((entry) => entry.book.workId)).toEqual(['loved', 'plain', 'unproven']);
  });

  it('eases down a book almost everyone has heard of', () => {
    const ranked = rank([seed('s1', [book('giant', { ratingsCount: 9_000_000 })]), seed('s2', [book('quiet', { ratingsCount: 40_000 })])]);
    expect(ranked.map((entry) => entry.book.workId)).toEqual(['quiet', 'giant']);
  });

  it('shows at most three books by one author', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id) => book(id, { author: id === 'e' ? 'Someone Else' : 'Prolific Writer' }));
    const ranked = rank([seed('s1', items)]);
    expect(ranked.map((entry) => entry.book.workId)).toEqual(['a', 'b', 'c', 'e']);
  });

  it('stops at the limit', () => {
    const ranked = rank(
      [
        seed(
          's1',
          ['a', 'b', 'c'].map((id) => book(id)),
        ),
      ],
      { limit: 2 },
    );
    expect(ranked).toHaveLength(2);
  });
});
