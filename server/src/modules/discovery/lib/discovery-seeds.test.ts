import { describe, expect, it } from 'vitest';

import { buildSeeds, type FinishedBook } from './discovery-seeds';

const NOW = new Date('2026-12-01T00:00:00Z');

function finished(title: string, extra: Partial<FinishedBook> = {}): FinishedBook {
  return { title, authors: ['An Author'], isbn: null, bookId: null, endedOn: '2026-11-01', rating: null, ...extra };
}

describe('buildSeeds', () => {
  it('puts well-rated and recent books first', () => {
    const seeds = buildSeeds(
      [
        finished('Old Favourite', { rating: 5, endedOn: '2016-01-01' }),
        finished('Recent Unrated'),
        finished('Recent Favourite', { rating: 5 }),
        finished('Recent Middling', { rating: 3 }),
      ],
      NOW,
    );
    expect(seeds.map((seed) => seed.title)).toEqual(['Recent Favourite', 'Recent Unrated', 'Old Favourite', 'Recent Middling']);
  });

  it('leaves out books rated under three stars', () => {
    const seeds = buildSeeds([finished('Disliked', { rating: 2 }), finished('Half Liked', { rating: 2.5 }), finished('Fine', { rating: 3 })], NOW);
    expect(seeds.map((seed) => seed.title)).toEqual(['Fine']);
  });

  it('counts a book read twice once, at its strongest, keeping the library copy and ISBN', () => {
    const seeds = buildSeeds(
      [
        finished('Dune', { authors: ['Frank Herbert'], bookId: 12, rating: 3, endedOn: '2020-01-01' }),
        finished('Dune', { authors: ['Frank Herbert'], isbn: '9780441172719', rating: 5 }),
      ],
      NOW,
    );
    expect(seeds).toHaveLength(1);
    expect(seeds[0]).toMatchObject({ title: 'Dune', author: 'Frank Herbert', bookId: 12, isbn: '9780441172719' });
    expect(seeds[0]!.weight).toBeCloseTo(1.5 * (0.5 + 0.5 * Math.exp(-(30 / 365.25) / 3)), 3);
  });

  it('weighs an undated read below a recent one', () => {
    const [first, second] = buildSeeds([finished('Undated', { endedOn: null }), finished('Dated')], NOW);
    expect(first!.title).toBe('Dated');
    expect(second!.weight).toBeCloseTo(0.6);
  });

  it('skips reads without a usable title and takes the first author', () => {
    const seeds = buildSeeds(
      [finished(''), finished('   '), { ...finished('Good Omens'), title: null }, finished('Good Omens', { authors: [] })],
      NOW,
    );
    expect(seeds).toEqual([expect.objectContaining({ title: 'Good Omens', author: null })]);
  });
});
