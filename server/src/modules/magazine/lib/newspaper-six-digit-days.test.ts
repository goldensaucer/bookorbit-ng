import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

import { magazineNamingKey, MagazineNamingReader, proveMagazineNaming, settleSixDigitOrder } from './magazine-issue-naming';
import { parseMagazinePath, sixDigitNameOf } from './magazine-issue-parser';

const names = (digits: string[], name = (day: string) => `Courier_${day}.pdf`) => digits.map((day) => `Courier/${name(day)}`);
const proofOf = (paths: string[]) => proveMagazineNaming(paths, 'newspaper').get(magazineNamingKey(paths[0]!));
const dateOf = (path: string, proven = {}) => parseMagazinePath(path, proven, 'newspaper').issueDate;

/** "251108" is 8 November 2025 or 25 November 2008: something else has to say which pair is the year. */
describe("a newspaper's six-digit days", () => {
  it('stay unread alone, when both orders give a real day', () => {
    expect(dateOf('Courier/Courier_251108.pdf')).toBeNull();
    expect(dateOf('Courier/Courier_081125.pdf')).toBeNull();
    expect(sixDigitNameOf('Courier/Courier_251108.pdf')).toEqual({ 'year-first': '2025-11-08', 'year-last': '2008-11-25' });
  });

  it('read by the year folder above them, with the year first or last', () => {
    expect(dateOf('Courier/1987/870412.pdf')).toBe('1987-04-12');
    expect(dateOf('Courier/1987/Courier 120487.pdf')).toBe('1987-04-12');
    expect(dateOf('Courier/1987/04/870412.pdf')).toBe('1987-04-12');
    expect(dateOf('Courier/2025/251108 Sport.pdf')).toBe('2025-11-08');
    // Neither end is the folder's year.
    expect(dateOf('Courier/1987/251108.pdf')).toBeNull();
    expect(sixDigitNameOf('Courier/1987/870412.pdf')).toBeNull();
  });

  it('read alone when only one order gives a real day', () => {
    expect(dateOf('Courier/Courier 871104.pdf')).toBe('1987-11-04');
    expect(dateOf('Courier/Courier 311287.pdf')).toBe('1987-12-31');
    expect(sixDigitNameOf('Courier/Courier 871104.pdf')).toEqual({ 'year-first': '1987-11-04', 'year-last': null });
  });

  it('take a two-digit year as the latest such year that is not in the future', () => {
    const thisYear = new Date().getUTCFullYear();
    const next = String((thisYear + 1) % 100).padStart(2, '0');

    expect(sixDigitNameOf(`Courier/${next}0704.pdf`)?.['year-first']).toBe(`${thisYear - 99}-07-04`);
    expect(sixDigitNameOf('Courier/000704.pdf')?.['year-first']).toBe('2000-07-04');
  });

  it.each(['Courier/Courier No. 251108.pdf', 'Courier/Courier 2025 251108.pdf', 'Courier/Courier 2511081.pdf', 'Courier/251108 251109.pdf'])(
    'leave %s as it read before, where the digits are a number or sit beside a year',
    (path) => {
      expect(sixDigitNameOf(path)).toBeNull();
      expect(parseMagazinePath(path, { sixDigits: 'year-first' }, 'newspaper')).toEqual(parseMagazinePath(path, {}, 'newspaper'));
    },
  );

  describe("settled from the title's other names", () => {
    it('follow the order under which the days read as a run', () => {
      const yearFirst = names(['251103', '251104', '251105', '251106', '251107', '251108', '251110']);
      const yearLast = names(['031125', '041125', '051125', '061125', '071125', '081125', '101125']);

      expect(proofOf(yearFirst)).toEqual({ naming: { sixDigits: 'year-first' }, decided: yearFirst });
      expect(proofOf(yearLast)).toEqual({ naming: { sixDigits: 'year-last' }, decided: yearLast });
      expect(dateOf(yearFirst[0]!, proofOf(yearFirst)!.naming)).toBe('2025-11-03');
      expect(dateOf(yearLast[0]!, proofOf(yearLast)!.naming)).toBe('2025-11-03');
    });

    it('follow a weekly run, and a monthly one over a few years', () => {
      const saturdays = names(['250104', '250111', '250118', '250125', '250201', '250208']);
      // Read the other way these are the 21st, 22nd and 23rd of each month of 2001: no paper's rhythm.
      const firstOfMonth = names([21, 22, 23].flatMap((year) => [1, 2, 3, 4, 5, 6].map((month) => `${year}0${month}01`)));

      expect(proofOf(saturdays)?.naming).toEqual({ sixDigits: 'year-first' });
      expect(proofOf(firstOfMonth)?.naming).toEqual({ sixDigits: 'year-first' });
    });

    it('follow a name only one order fits, however few the names', () => {
      const paths = names(['871104', '251103', '251104']);

      expect(proofOf(paths)).toEqual({ naming: { sixDigits: 'year-first' }, decided: paths.slice(1) });
      expect(dateOf(paths[1]!, proofOf(paths)!.naming)).toBe('2025-11-03');
    });

    it('settle day and month too, once the year is known to come last', () => {
      const paths = names(['110325', '110425', '110525', '111325', '111425']);
      const proof = proofOf(paths)!;

      expect(proof.naming).toEqual({ 'NN-NN-YYYY': 'month-first', sixDigits: 'year-last' });
      expect(dateOf(paths[0]!, proof.naming)).toBe('2025-11-03');
      expect(dateOf(paths[4]!, proof.naming)).toBe('2025-11-14');
    });

    it('carry the edition of a name once it has a date', () => {
      const paths = names(['251103', '251104', '251105', '251106', '251106 Sport'], (day) => `Courier ${day}.pdf`);

      expect(parseMagazinePath(paths[4]!, proofOf(paths)!.naming, 'newspaper')).toMatchObject({
        issueDate: '2025-11-06',
        kind: 'supplement',
        issueEdition: 'Sport',
        label: '6 November 2025 · Sport',
      });
    });

    it.each([
      ['three names', ['251103', '251104', '251105']],
      ['names scattered over a year', ['250103', '250214', '250630', '251108']],
      ['names that prove both orders', ['871104', '311287', '251103']],
      // The first of each month of 2021, or the 21st of each month of 2001.
      ['one year of a monthly', ['210101', '210201', '210301', '210401', '210501', '210601']],
      // The first of each month for nine years, or nine days in a row each month of 2001: both read as a run.
      ['a run either way', [17, 18, 19, 20, 21, 22, 23, 24, 25].flatMap((year) => [1, 2, 3, 4, 5, 6].map((month) => `${year}0${month}01`))],
    ])('stay open with %s', (_, digits) => {
      const paths = names(digits);

      expect(proofOf(paths)).toBeUndefined();
      expect(dateOf(paths.at(-1)!)).toBeNull();
    });

    it("are a newspaper's alone: a magazine's names prove nothing by them", () => {
      const paths = names(['251103', '251104', '251105', '251106', '251107']);

      expect(proveMagazineNaming(paths, 'magazine').size).toBe(0);
      expect(parseMagazinePath(paths[0]!, { sixDigits: 'year-first' }, 'magazine').issueDate).toBeNull();
    });
  });

  describe('settleSixDigitOrder', () => {
    const both = (yearFirst: string, yearLast: string) => ({ 'year-first': yearFirst, 'year-last': yearLast });

    it('needs four days before a run says anything', () => {
      const days = [both('2025-11-03', '2003-11-25'), both('2025-11-04', '2004-11-25'), both('2025-11-05', '2005-11-25')];

      expect(settleSixDigitOrder(days)).toBeUndefined();
      expect(settleSixDigitOrder([...days, both('2025-11-06', '2006-11-25')])).toBe('year-first');
      expect(settleSixDigitOrder([])).toBeUndefined();
    });
  });

  describe('through a scan', () => {
    let root: string;

    beforeEach(async () => {
      root = await mkdtemp(join(tmpdir(), 'newspaper-six-digits-'));
    });

    afterEach(async () => {
      await rm(root, { recursive: true, force: true });
    });

    it("lists the title's folder for a six-digit name, and gives every such file the same proof", async () => {
      const paths = [...names(['251103', '251104', '251105', '251106', '251107']), 'Courier/Courier - 2025-11-08.pdf', 'Herald/Herald_251103.pdf'];
      for (const path of paths) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), '');
      }
      const reader = new MagazineNamingReader(undefined, 'newspaper');

      const proof = await reader.read(root, paths[0]!);
      expect(proof).toEqual({ naming: { sixDigits: 'year-first' }, decided: paths.slice(0, 5) });
      expect(await reader.read(root, paths[4]!)).toBe(proof);
      // One file proves nothing for its title, and a magazine library never asks.
      expect(await reader.read(root, 'Herald/Herald_251103.pdf')).toEqual({ naming: {}, decided: [] });
      expect(await new MagazineNamingReader().read(root, paths[0]!)).toEqual({ naming: {}, decided: [] });
    });
  });
});
