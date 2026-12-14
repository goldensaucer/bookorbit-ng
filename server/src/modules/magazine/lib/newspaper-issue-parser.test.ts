import type { PeriodicalKind } from '@bookorbit/types';

import { magazineNamingKey, MagazineNamingReader, proveMagazineNaming } from './magazine-issue-naming';
import { parseMagazinePath } from './magazine-issue-parser';

type Reading = { issueDate: string | null; precision: string | null; issueNumber: string | null; label: string | null };

function read(path: string, periodical: 'magazine' | 'newspaper'): Reading {
  const { issueDate, precision, issueNumber, label } = parseMagazinePath(path, {}, periodical);
  return { issueDate, precision, issueNumber, label };
}

const day = (issueDate: string, label: string): Reading => ({ issueDate, precision: 'day', issueNumber: null, label });

/** A newspaper library reads a name the way a magazine library does, except where a paper's habits differ. */
describe('parseMagazinePath for a newspaper library', () => {
  it.each([
    ['The Guardian/2025/11/The Guardian - 2025-11-08.pdf', day('2025-11-08', '8 November 2025')],
    ['The Guardian/Guardian_20251108.pdf', day('2025-11-08', '8 November 2025')],
    ['Guardian_20251108.pdf', day('2025-11-08', '8 November 2025')],
    ['The Guardian/2025/11/08.pdf', day('2025-11-08', '8 November 2025')],
    ['The Guardian/The Guardian 08-11-2025.pdf', day('2025-11-08', '8 November 2025')],
    ['The Guardian/The Guardian 2025-07-08.pdf', day('2025-07-08', '8 July 2025')],
    ['The Guardian/Saturday 8 November 2025.pdf', day('2025-11-08', '8 November 2025')],
  ])('reads %s as a day in either kind of library', (path, expected) => {
    expect(read(path, 'newspaper')).toEqual(expected);
    expect(read(path, 'magazine')).toEqual(expected);
  });

  it('reads four digits below a year folder as a month and a day, where a magazine has an issue number', () => {
    expect(read('The Times/2025/1108.pdf', 'newspaper')).toEqual(day('2025-11-08', '8 November 2025'));
    expect(read('The Times/2024/0229.pdf', 'newspaper')).toEqual(day('2024-02-29', '29 February 2024'));
    // Day first, where only that order makes a date.
    expect(read('The Times/2025/2511.pdf', 'newspaper')).toEqual(day('2025-11-25', '25 November 2025'));

    expect(read('The Times/2025/1108.pdf', 'magazine')).toMatchObject({ issueNumber: '1108', precision: 'year' });
  });

  it('keeps four digits that are no date, and those with no title folder above the year, as they read for a magazine', () => {
    expect(read('The Times/2025/1340.pdf', 'newspaper')).toEqual(read('The Times/2025/1340.pdf', 'magazine'));
    expect(read('2025/1108.pdf', 'newspaper')).toEqual(read('2025/1108.pdf', 'magazine'));
  });

  it('reads eight digits that end in a year as a day, day first unless only month first is a date', () => {
    expect(read('The Guardian/Guardian 08112025.pdf', 'newspaper')).toEqual(day('2025-11-08', '8 November 2025'));
    expect(read('The Guardian/Guardian_25112025.pdf', 'newspaper')).toEqual(day('2025-11-25', '25 November 2025'));
    expect(read('The Guardian/Guardian_11252025.pdf', 'newspaper')).toEqual(day('2025-11-25', '25 November 2025'));

    expect(read('The Guardian/Guardian 08112025.pdf', 'magazine').issueDate).toBeNull();
  });

  it('leaves six digits unread, since nothing says which pair is the year', () => {
    expect(read('The Guardian/Guardian_251108.pdf', 'newspaper')).toMatchObject({ issueDate: null, issueNumber: null });
  });

  it('reads a year folder over a number as a month, where a magazine has an issue number', () => {
    expect(read('The Guardian/2025/11.pdf', 'newspaper')).toEqual({
      issueDate: '2025-11-01',
      precision: 'month',
      issueNumber: null,
      label: 'November 2025',
    });
    expect(read('The Guardian/2025/11.pdf', 'magazine')).toMatchObject({ issueNumber: '11' });
  });

  it('reads a year and a number as a month, and as an issue only where no month fits', () => {
    expect(read('The Guardian/The Guardian 2024-03.pdf', 'newspaper')).toMatchObject({ issueDate: '2024-03-01', precision: 'month' });
    expect(read('The Guardian/The Guardian 2024-13.pdf', 'newspaper')).toMatchObject({ issueNumber: '13' });
    expect(read('The Guardian/The Guardian 25-2024.pdf', 'newspaper')).toMatchObject({ issueNumber: '25' });
  });

  it('keeps an issue number a name states beside its date', () => {
    expect(read('The Guardian/The Guardian No. 11234 - 2025-11-09.pdf', 'newspaper')).toMatchObject({
      issueDate: '2025-11-09',
      precision: 'day',
      issueNumber: '11234',
    });
  });
});

describe("a newspaper title's own names", () => {
  const dayFirstRun = ['Le Monde/Le Monde 08-11-2025.pdf', 'Le Monde/Le Monde 09-11-2025.pdf', 'Le Monde/Le Monde 10-11-2025.pdf'];
  const monthFirstRun = ['The Post/The Post 11-08-2025.pdf', 'The Post/The Post 11-25-2025.pdf', 'The Post/The Post 11-26-2025.pdf'];
  const numberedRun = ['Zine/Zine 2024-11.pdf', 'Zine/Zine 2024-12.pdf', 'Zine/Zine 2024-13.pdf', 'Zine/Zine 2024-14.pdf'];

  /** The first file of a run, read with whatever the run's names prove for that kind of library. */
  function firstOf(paths: string[], kind: PeriodicalKind) {
    const proven = proveMagazineNaming(paths, kind).get(magazineNamingKey(paths[0]!));
    return parseMagazinePath(paths[0]!, proven?.naming ?? {}, kind);
  }

  it('can prove a title writes the month first, the one question its other files settle', () => {
    expect(proveMagazineNaming(monthFirstRun, 'newspaper').get(magazineNamingKey(monthFirstRun[0]!))?.naming).toEqual({
      'NN-NN-YYYY': 'month-first',
    });
    expect(firstOf(monthFirstRun, 'newspaper')).toMatchObject({ issueDate: '2025-11-08', precision: 'day' });
    expect(firstOf(dayFirstRun, 'newspaper')).toMatchObject({ issueDate: '2025-11-08', precision: 'day' });
  });

  it('never lets them turn a date into an issue number, as a magazine title can', () => {
    expect(proveMagazineNaming(numberedRun, 'newspaper').size).toBe(0);
    expect(firstOf(numberedRun, 'newspaper')).toMatchObject({ issueDate: '2024-11-01', precision: 'month', issueNumber: null });
    expect(firstOf(numberedRun, 'magazine')).toMatchObject({ issueNumber: '11' });
  });

  it('carries the kind of library on the reader a scan shares', () => {
    expect(new MagazineNamingReader().kind).toBe('magazine');
    expect(new MagazineNamingReader(undefined, 'newspaper').kind).toBe('newspaper');
  });
});
