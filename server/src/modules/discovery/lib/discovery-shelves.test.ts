import { describe, expect, it } from 'vitest';

import type { RankSeed } from './discovery-rank';
import { groupSeedsByGenre, pickDistinctShelves } from './discovery-shelves';

function seed(bookId: number | null, weight = 1): RankSeed {
  return { workId: `w${bookId ?? 'x'}-${weight}`, title: `Book ${bookId}`, bookId, weight, items: [] };
}

function genres(entries: Record<number, string[]>): Map<number, string[]> {
  return new Map(Object.entries(entries).map(([bookId, names]) => [Number(bookId), names]));
}

function shelf(name: string, ...workIds: string[]) {
  return { name, books: workIds.map((workId) => ({ workId })) };
}

describe('groupSeedsByGenre', () => {
  it('groups finished books under the genres the library gives them, heaviest genre first', () => {
    const seeds = [seed(1, 1.5), seed(2, 1), seed(3, 1), seed(4, 0.6), seed(5, 0.6)];
    const groups = groupSeedsByGenre(seeds, genres({ 1: ['Crime'], 2: ['Crime'], 3: ['Business'], 4: ['Business'], 5: ['Poetry'] }));

    expect(groups.map((group) => [group.genre, group.seeds.map((member) => member.bookId)])).toEqual([
      ['Crime', [1, 2]],
      ['Business', [3, 4]],
    ]);
  });

  it('leaves out a genre with one finished book behind it', () => {
    const groups = groupSeedsByGenre([seed(1), seed(2), seed(3)], genres({ 1: ['Crime', 'Noir'], 2: ['Crime'], 3: ['Travel'] }));

    expect(groups.map((group) => group.genre)).toEqual(['Crime']);
  });

  it('reads one genre whatever its capitals and spacing, and counts a book once for it', () => {
    const groups = groupSeedsByGenre([seed(1), seed(2), seed(3)], genres({ 1: ['Self Help', 'self  help'], 2: [' SELF HELP '], 3: ['Art'] }));

    expect(groups).toHaveLength(1);
    expect(groups[0]!.genre).toBe('Self Help');
    expect(groups[0]!.seeds.map((member) => member.bookId)).toEqual([1, 2]);
  });

  it('puts a genre that nearly every finished book carries after the ones that divide them', () => {
    const seeds = [seed(1), seed(2), seed(3), seed(4), seed(5)];
    const groups = groupSeedsByGenre(
      seeds,
      genres({
        1: ['Fiction', 'Thriller'],
        2: ['Fiction', 'Thriller'],
        3: ['Fiction', 'Fantasy'],
        4: ['Fiction', 'Fantasy'],
        5: ['Fiction'],
      }),
    );

    expect(groups.map((group) => group.genre)).toEqual(['Fantasy', 'Thriller', 'Fiction']);
  });

  it('counts nothing for a finished book that is not in the library or carries no genre', () => {
    const groups = groupSeedsByGenre([seed(null), seed(1), seed(2), seed(3)], genres({ 1: ['Crime'], 2: ['Crime'] }));

    expect(groups.map((group) => [group.genre, group.seeds.length])).toEqual([['Crime', 2]]);
  });

  it('has no genres to offer a reader with nothing finished', () => {
    expect(groupSeedsByGenre([], new Map())).toEqual([]);
  });
});

describe('pickDistinctShelves', () => {
  it('keeps the order given and stops at the limit', () => {
    const candidates = [shelf('a', '1', '2', '3', '4'), shelf('b', '5', '6', '7', '8'), shelf('c', '9', '10', '11', '12')];

    expect(pickDistinctShelves(candidates, 2).map((chosen) => chosen.name)).toEqual(['a', 'b']);
  });

  it('leaves out a shelf with too few books to be a row of its own', () => {
    const candidates = [shelf('thin', '1', '2', '3'), shelf('full', '4', '5', '6', '7')];

    expect(pickDistinctShelves(candidates, 8).map((chosen) => chosen.name)).toEqual(['full']);
  });

  it('leaves out a shelf that mostly repeats the ones before it, such as the next book of a series', () => {
    const candidates = [
      shelf('first of a series', '1', '2', '3', '4'),
      shelf('second of the series', '1', '2', '3', '9'),
      shelf('something else', '1', '2', '5', '6'),
    ];

    expect(pickDistinctShelves(candidates, 8).map((chosen) => chosen.name)).toEqual(['first of a series', 'something else']);
  });

  it('measures a shelf against every shelf chosen before it, not only the last', () => {
    const candidates = [shelf('a', '1', '2', '3', '4'), shelf('b', '5', '6', '7', '8'), shelf('c', '1', '2', '5', '6', '9')];

    expect(pickDistinctShelves(candidates, 8).map((chosen) => chosen.name)).toEqual(['a', 'b']);
  });

  it('does not hold a skipped shelf against the ones after it', () => {
    const candidates = [shelf('a', '1', '2', '3', '4'), shelf('thin', '5', '6'), shelf('c', '5', '6', '7', '8')];

    expect(pickDistinctShelves(candidates, 8).map((chosen) => chosen.name)).toEqual(['a', 'c']);
  });
});
