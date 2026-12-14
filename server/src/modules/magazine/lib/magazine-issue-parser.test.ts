import { formatMagazineIssueKey, type MagazineIssueParse } from '@bookorbit/types';
import { describe, expect, it } from 'vitest';

import { magazineIssueSortKey, parseMagazinePath, withArchiveFolderDate } from './magazine-issue-parser';

type Case = [path: string, expected: Partial<MagazineIssueParse>];

const SERIES_INDEX_RE = /^[0-9]+([.][0-9]+)?$/;

function month(magazineName: string | null, issueDate: string, label: string): Partial<MagazineIssueParse> {
  const [year, mm] = issueDate.split('-');
  return { magazineName, issueDate, precision: 'month', label, sortKey: `${year}.${mm}00`, kind: 'regular' };
}

describe('parseMagazinePath', () => {
  it('reads the Harvard Business Review reference file', () => {
    expect(parseMagazinePath('Harvard_Business_Review_-_NovemberDecember_2026.pdf')).toEqual({
      magazineName: 'Harvard Business Review',
      issueDate: '2026-11-01',
      precision: 'month',
      issueNumber: null,
      issueVolume: null,
      kind: 'regular',
      label: 'November-December 2026',
      issueEndDate: '2026-12-01',
      issueNumberEnd: null,
      sortKey: '2026.1100',
    });
  });

  describe('month issues', () => {
    it.each<Case>([
      ['Wired/2024/Wired - 2024-03.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['Wired/Wired - March 2024.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['Wired - Mar 2024.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['Wired - Mar. 2024.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['Popular Mechanics - Sept 2024.pdf', month('Popular Mechanics', '2024-09-01', 'September 2024')],
      ['The Atlantic - 2024 March.pdf', month('The Atlantic', '2024-03-01', 'March 2024')],
      ['National Geographic/12.1997.pdf', month('National Geographic', '1997-12-01', 'December 1997')],
      ['National Geographic/1997-12.pdf', month('National Geographic', '1997-12-01', 'December 1997')],
      ['Wired/2024/March.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['2024-03.pdf', month(null, '2024-03-01', 'March 2024')],
      ['Wired_UK_-_March_2024.pdf', month('Wired UK', '2024-03-01', 'March 2024')],
      ['Wired.UK.March.2024.pdf', month('Wired UK', '2024-03-01', 'March 2024')],
      ['Harvard.Business.Review.2026.11.pdf', month('Harvard Business Review', '2026-11-01', 'November 2026')],
      ['Wired - March 2024.epub', month('Wired', '2024-03-01', 'March 2024')],
      ['Wired - March 2024.cbz', month('Wired', '2024-03-01', 'March 2024')],
      ['Wired - March 2024', month('Wired', '2024-03-01', 'March 2024')],
      ['Wired\\2024\\Wired - 2024-03.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['Condé Nast/Wired/2024/Wired - 2024-03.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['Wired (2024)/Wired - 2024-03.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['Wired/Back Issues/Wired - 2019-05.pdf', month('Wired', '2019-05-01', 'May 2019')],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe('month ranges', () => {
    it.each<Case>([
      ['Foreign Affairs/Jan-Feb 2024.pdf', month('Foreign Affairs', '2024-01-01', 'January-February 2024')],
      ['Foreign Affairs - JulyAugust 2024.pdf', month('Foreign Affairs', '2024-07-01', 'July-August 2024')],
      ['Foreign Affairs - July & August 2024.pdf', month('Foreign Affairs', '2024-07-01', 'July-August 2024')],
      ['Foreign Affairs - Mar-Apr 2024.pdf', month('Foreign Affairs', '2024-03-01', 'March-April 2024')],
      ['Foreign Affairs - 2024 Mar-Apr.pdf', month('Foreign Affairs', '2024-03-01', 'March-April 2024')],
      ['Harvard Business Review - November–December 2026.pdf', month('Harvard Business Review', '2026-11-01', 'November-December 2026')],
      ['harvard_business_review_-_novemberdecember_2026.pdf', month('harvard business review', '2026-11-01', 'November-December 2026')],
      ['HBR/Harvard Business Review - NovemberDecember 2026.pdf', month('HBR', '2026-11-01', 'November-December 2026')],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe('dated issues', () => {
    it.each<Case>([
      [
        'The Economist/The Economist - 2024-03-16.pdf',
        { magazineName: 'The Economist', issueDate: '2024-03-16', precision: 'day', label: '16 March 2024', sortKey: '2024.0316' },
      ],
      ['Time - 2024.03.25.pdf', { magazineName: 'Time', issueDate: '2024-03-25', precision: 'day', label: '25 March 2024' }],
      ['Time - 25 March 2024.pdf', { magazineName: 'Time', issueDate: '2024-03-25', precision: 'day' }],
      ['Time - 25th March 2024.pdf', { magazineName: 'Time', issueDate: '2024-03-25', precision: 'day' }],
      ['Time - March 25, 2024.pdf', { magazineName: 'Time', issueDate: '2024-03-25', precision: 'day' }],
      ['Time - 25.03.2024.pdf', { magazineName: 'Time', issueDate: '2024-03-25', precision: 'day' }],
      ['Time - 03-25-2024.pdf', { magazineName: 'Time', issueDate: '2024-03-25', precision: 'day' }],
      ['Wired - 2024-03-01.pdf', { issueDate: '2024-03-01', precision: 'day', label: '1 March 2024', sortKey: '2024.0301' }],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe('weekly issues', () => {
    it.each<Case>([
      ['Wired - 2024-W12.pdf', { issueDate: '2024-03-18', precision: 'week', label: 'Week 12, 2024', sortKey: '2024.0318' }],
      ['Wired - Week 12 2024.pdf', { magazineName: 'Wired', issueDate: '2024-03-18', precision: 'week' }],
      ['Wired - 2024 Week 12.pdf', { magazineName: 'Wired', issueDate: '2024-03-18', precision: 'week' }],
      ['Wired - 2025-W01.pdf', { issueDate: '2024-12-30', precision: 'week', label: 'Week 1, 2025', sortKey: '2024.1230' }],
      ['Wired - 2026-W53.pdf', { issueDate: '2026-12-28', precision: 'week' }],
      ['Stern/Stern - KW 12 2024.pdf', { magazineName: 'Stern', issueDate: '2024-03-18', precision: 'week', label: 'Week 12, 2024' }],
      // 2024 has no week 53, so the name dates nothing.
      ['Wired - 2024-W53.pdf', { magazineName: 'Wired', issueDate: null, precision: null, label: null, sortKey: null }],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe('names with two numbers', () => {
    it.each<Case>([
      ['Wired - 03.2024.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['Der Spiegel/Der Spiegel 12-2024.pdf', month('Der Spiegel', '2024-12-01', 'December 2024')],
      ['Wired - 05.03.2024.pdf', { issueDate: '2024-03-05', precision: 'day', label: '5 March 2024' }],
      ['Wired/2024/03.pdf', { magazineName: 'Wired', issueDate: '2024-01-01', precision: 'year', issueNumber: '3', label: '2024 #3' }],
      ['Wired - 2023-24.pdf', { magazineName: 'Wired', issueDate: '2023-01-01', precision: 'year', issueNumber: '24', label: '2023 #24' }],
      [
        'Wired - Issue 7-8 2024.pdf',
        { magazineName: 'Wired', issueDate: '2024-01-01', precision: 'year', issueNumber: '7', issueNumberEnd: '8', label: '2024 #7-8' },
      ],
      ['Wired USA - 2024-03+04.pdf', month('Wired USA', '2024-03-01', 'March-April 2024')],
      ['Wired - Dec 2024-Jan 2025.pdf', month('Wired', '2024-12-01', 'December-January 2024-25')],
      ['Wired - Dec-Jan 2025.pdf', month('Wired', '2024-12-01', 'December-January 2024-25')],
      [
        'The Economist - 8-14 Nov 2025.pdf',
        {
          magazineName: 'The Economist',
          issueDate: '2025-11-08',
          precision: 'day',
          issueEndDate: '2025-11-14',
          label: '8-14 November 2025',
          sortKey: '2025.1108',
        },
      ],
      [
        'New Scientist/2024/New Scientist 3482 - 16 March 2024.pdf',
        { magazineName: 'New Scientist', issueDate: '2024-03-16', precision: 'day', issueNumber: '3482', label: '16 March 2024 #3482' },
      ],
      [
        'Nintendo Power/Nintendo Power 022 (1991-03).cbz',
        { magazineName: 'Nintendo Power', issueDate: '1991-03-01', issueNumber: '22', label: 'March 1991 #22', sortKey: '1991.0300' },
      ],
      ['Edge 395 (April 2024).pdf', { magazineName: 'Edge', issueDate: '2024-04-01', issueNumber: '395', label: 'April 2024 #395' }],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe('double issues', () => {
    it.each<Case>([
      [
        'Foreign Affairs/Jan-Feb 2024.pdf',
        { issueDate: '2024-01-01', precision: 'month', issueEndDate: '2024-02-01', label: 'January-February 2024' },
      ],
      ['Wired - Dec 2024-Jan 2025.pdf', { issueDate: '2024-12-01', issueEndDate: '2025-01-01', label: 'December-January 2024-25' }],
      ['Wired - Jan-Mar 2024.pdf', { issueDate: '2024-01-01', issueEndDate: '2024-03-01', label: 'January-March 2024' }],
      [
        'The Economist - 29 Nov-5 Dec 2025.pdf',
        { issueDate: '2025-11-29', precision: 'day', issueEndDate: '2025-12-05', label: '29 November-5 December 2025' },
      ],
      [
        'The Economist - 27 Dec 2025-2 Jan 2026.pdf',
        { issueDate: '2025-12-27', precision: 'day', issueEndDate: '2026-01-02', label: '27 December 2025-2 January 2026' },
      ],
      ['Nature Vol. 5 No. 7-8.pdf', { issueVolume: '5', issueNumber: '7', issueNumberEnd: '8', label: 'Vol. 5 No. 7-8' }],
      ['Wired - 2024-07 #07-08.pdf', { issueDate: '2024-07-01', issueNumber: '7', issueNumberEnd: '8', label: 'July 2024 #7-8' }],
      ['Wired - No. 8-7.pdf', { issueNumber: '8', issueNumberEnd: null, label: '#8' }],
      ['Wired - March 2024.pdf', { issueEndDate: null, issueNumberEnd: null }],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe("names the magazine's other files settle", () => {
    it('reads a name that fits two ways the way the other names prove', () => {
      expect(parseMagazinePath("c't/c't 2024-03.pdf")).toMatchObject({ issueDate: '2024-03-01', precision: 'month', label: 'March 2024' });
      expect(parseMagazinePath("c't/c't 2024-03.pdf", { 'YYYY-NN': 'issue' })).toMatchObject({
        issueDate: '2024-01-01',
        precision: 'year',
        issueNumber: '3',
        label: '2024 #3',
        sortKey: '2024.0003',
      });
      expect(parseMagazinePath('Time/Time 03-05-2024.pdf')).toMatchObject({ issueDate: '2024-05-03', precision: 'day' });
      expect(parseMagazinePath('Time/Time 03-05-2024.pdf', { 'NN-NN-YYYY': 'month-first' })).toMatchObject({
        issueDate: '2024-03-05',
        precision: 'day',
      });
      expect(parseMagazinePath('Old/Old 1923-07-08.pdf', { 'YYYY-NN-NN': 'months' })).toMatchObject({
        issueDate: '1923-07-01',
        precision: 'month',
        issueEndDate: '1923-08-01',
        label: 'July-August 1923',
      });
    });

    it('leaves a name that only one reading fits as it is', () => {
      expect(parseMagazinePath("c't/c't 2024-13.pdf", { 'YYYY-NN': 'month' })).toMatchObject({ precision: 'year', issueNumber: '13' });
      expect(parseMagazinePath('Wired - March 2024.pdf', { 'YYYY-NN': 'issue' })).toMatchObject({ issueDate: '2024-03-01', precision: 'month' });
    });
  });

  describe('seasons and quarters', () => {
    it.each<Case>([
      [
        'Granta/Granta Spring 2024.pdf',
        { magazineName: 'Granta', issueDate: '2024-03-01', precision: 'season', label: 'Spring 2024', sortKey: '2024.0300' },
      ],
      ['Granta - Summer 2024.pdf', { issueDate: '2024-06-01', precision: 'season', label: 'Summer 2024' }],
      ['Granta - Autumn 2024.pdf', { issueDate: '2024-09-01', precision: 'season', label: 'Autumn 2024' }],
      ['Granta - Fall 2024.pdf', { issueDate: '2024-09-01', precision: 'season', label: 'Fall 2024' }],
      ['Granta - Winter 2024.pdf', { issueDate: '2024-01-01', precision: 'season', label: 'Winter 2024', sortKey: '2024.0100' }],
      [
        "Lapham's Quarterly - Winter 2023-24.pdf",
        { magazineName: "Lapham's Quarterly", issueDate: '2023-12-01', precision: 'season', label: 'Winter 2023-24', sortKey: '2023.1200' },
      ],
      ["Lapham's Quarterly - Winter 2023-2024.pdf", { issueDate: '2023-12-01', label: 'Winter 2023-24' }],
      ['granta_spring_2024.pdf', { magazineName: 'granta', issueDate: '2024-03-01', precision: 'season', label: 'Spring 2024' }],
      [
        'Geo/Geo - Herbst 2024.pdf',
        { magazineName: 'Geo', issueDate: '2024-09-01', precision: 'season', label: 'Herbst 2024', sortKey: '2024.0900' },
      ],
      ['Granta - Fall-Winter 2024.pdf', { magazineName: 'Granta', issueDate: '2024-09-01', precision: 'season', label: 'Fall-Winter 2024' }],
      [
        'Wired - Summer Special 2024.pdf',
        { magazineName: 'Wired', kind: 'special', issueDate: '2024-06-01', precision: 'season', label: 'Summer 2024' },
      ],
      ['Wired - Q2 2024.pdf', { magazineName: 'Wired', issueDate: '2024-04-01', precision: 'quarter', label: 'Q2 2024', sortKey: '2024.0400' }],
      ['Wired - 2024 Q4.pdf', { issueDate: '2024-10-01', precision: 'quarter', label: 'Q4 2024' }],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe('issue numbers and volumes', () => {
    it.each<Case>([
      ['MagPi/MagPi #142.pdf', { magazineName: 'MagPi', issueDate: null, issueNumber: '142', label: '#142', sortKey: '142' }],
      [
        'The MagPi - Issue 142 - June 2024.pdf',
        { magazineName: 'The MagPi', issueDate: '2024-06-01', issueNumber: '142', label: 'June 2024 #142', sortKey: '2024.0600' },
      ],
      ['Mad Magazine No. 512.cbz', { magazineName: 'Mad Magazine', issueNumber: '512', sortKey: '512' }],
      ['Mad Magazine Nr 512.cbz', { magazineName: 'Mad Magazine', issueNumber: '512' }],
      ['Mad Magazine #007.cbz', { issueNumber: '7', label: '#7', sortKey: '7' }],
      ['Nature Vol. 5 No. 3.pdf', { magazineName: 'Nature', issueVolume: '5', issueNumber: '3', label: 'Vol. 5 No. 3', sortKey: '5.0003' }],
      [
        'Nature - Volume 12, Issue 7 - July 2024.pdf',
        { magazineName: 'Nature', issueVolume: '12', issueNumber: '7', label: 'July 2024 Vol. 12 No. 7', sortKey: '2024.0700' },
      ],
      [
        "c't/c't 25-2024.pdf",
        { magazineName: "c't", issueNumber: '25', issueDate: '2024-01-01', precision: 'year', label: '2024 #25', sortKey: '2024.0025' },
      ],
      ["c't 25-2024.pdf", { magazineName: "c't", issueNumber: '25', sortKey: '2024.0025' }],
      [
        'Linux Format - No. 3 2024.pdf',
        { magazineName: 'Linux Format', issueNumber: '3', issueDate: '2024-01-01', label: '2024 #3', sortKey: '2024.0003' },
      ],
      ['Linux Format - No. 3-2024.pdf', { magazineName: 'Linux Format', issueNumber: '3', issueDate: '2024-01-01', sortKey: '2024.0003' }],
      ['MagPi - Issue 142 - 2024.pdf', { issueNumber: '142', precision: 'year', label: '2024 #142', sortKey: '2024.0142' }],
      [
        'Nintendo Power/Volume 01.cbr',
        { magazineName: 'Nintendo Power', issueDate: null, issueVolume: '1', issueNumber: null, label: 'Vol. 1', sortKey: '1' },
      ],
      ['Nintendo Power/Volume 268.pdf', { magazineName: 'Nintendo Power', issueVolume: '268', label: 'Vol. 268', sortKey: '268' }],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe('issue kinds', () => {
    it.each<Case>([
      [
        'Wired - Special Edition 2024.pdf',
        { magazineName: 'Wired', kind: 'special', issueDate: '2024-01-01', precision: 'year', label: '2024', sortKey: '2024.0000' },
      ],
      ['Wired/Specials/Wired - Best of 2023.pdf', { magazineName: 'Wired', kind: 'compilation', issueDate: '2023-01-01' }],
      ['Wired/Specials/Wired - Gadgets 2023.pdf', { magazineName: 'Wired', kind: 'special', issueDate: '2023-01-01' }],
      ['Wired/Annuals/Wired Annual 2023.pdf', { magazineName: 'Wired', kind: 'annual', issueDate: '2023-01-01' }],
      ['Wired - Yearbook 2023.pdf', { magazineName: 'Wired', kind: 'annual' }],
      ['Wired - Supplement - March 2024.pdf', { magazineName: 'Wired', kind: 'supplement', issueDate: '2024-03-01', label: 'March 2024' }],
      ["Wired - Collector's Edition 2020.pdf", { magazineName: 'Wired', kind: 'compilation' }],
      ['Wired/2024/Wired - Special.pdf', { magazineName: 'Wired', kind: 'special', issueDate: '2024-01-01', precision: 'year', label: '2024' }],
      ['Wired - Best of 2023.pdf', { magazineName: 'Wired', kind: 'compilation', issueDate: '2023-01-01' }],
      ['Wired/Wired - Hors-Série 2024.pdf', { magazineName: 'Wired', kind: 'special', issueDate: '2024-01-01' }],
      ['Annual Review/Annual Review - March 2024.pdf', { magazineName: 'Annual Review', kind: 'regular', issueDate: '2024-03-01' }],
      ['Best of British/Best of British - June 2024.pdf', { magazineName: 'Best of British', kind: 'regular', issueDate: '2024-06-01' }],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  describe('years and leftovers', () => {
    it.each<Case>([
      ['Wired 2024.pdf', { magazineName: 'Wired', issueDate: '2024-01-01', precision: 'year', label: '2024', sortKey: '2024.0000' }],
      ['Wired - 2024-13.pdf', { magazineName: 'Wired', issueDate: '2024-01-01', precision: 'year', issueNumber: '13', sortKey: '2024.0013' }],
      ['Mayfair 2024.pdf', { magazineName: 'Mayfair', precision: 'year', issueNumber: null }],
      ['Private Eye 1617.pdf', { magazineName: 'Private Eye', issueDate: null, issueNumber: '1617', label: '#1617', sortKey: '1617' }],
      [
        'Private Eye/2024/Private Eye 1617.pdf',
        { magazineName: 'Private Eye', issueDate: '2024-01-01', issueNumber: '1617', label: '2024 #1617', sortKey: '2024.1617' },
      ],
      ['Wired - March 2024 (1).pdf', { magazineName: 'Wired', issueNumber: null, label: 'March 2024', sortKey: '2024.0300' }],
      ['Wired - March 2024 2.pdf', { magazineName: 'Wired', issueNumber: null, label: 'March 2024' }],
      ['Decanter - June 2024.pdf', month('Decanter', '2024-06-01', 'June 2024')],
      ['Marketing Week/Marketing Week - 2024-03.pdf', month('Marketing Week', '2024-03-01', 'March 2024')],
      ['Magazines/Wired - March 2024.pdf', month('Wired', '2024-03-01', 'March 2024')],
      ['2000 AD - March 2024.pdf', month('2000 AD', '2024-03-01', 'March 2024')],
      ['2000 AD/2000 AD 2300.pdf', { magazineName: '2000 AD', issueDate: null, issueNumber: '2300', label: '#2300', sortKey: '2300' }],
      [
        'Some Magazine.pdf',
        { magazineName: 'Some Magazine', issueDate: null, precision: null, issueNumber: null, label: null, sortKey: null, kind: 'regular' },
      ],
      ['', { magazineName: null, issueDate: null, label: null, sortKey: null, kind: 'regular' }],
    ])('%s', (path, expected) => {
      expect(parseMagazinePath(path)).toMatchObject(expected);
    });
  });

  it('produces sort keys that the series index accepts and that sort issues by date', () => {
    const paths = [
      'Wired - 2024-03-25.pdf',
      'Wired - 2024-W12.pdf',
      'Wired - March 2024.pdf',
      'Wired - Q1 2024.pdf',
      'Wired - Winter 2023-24.pdf',
      'Wired - 2023.pdf',
      'Wired - November-December 2024.pdf',
    ];
    const keys = paths.map((path) => parseMagazinePath(path).sortKey);
    for (const key of keys) expect(key).toMatch(SERIES_INDEX_RE);

    const asSeriesOrder = (key: string) => key.split('.').map(Number);
    const sorted = [...keys].sort((a, b) => {
      const [aWhole, aFrac] = asSeriesOrder(a!);
      const [bWhole, bFrac] = asSeriesOrder(b!);
      return aWhole - bWhole || aFrac - bFrac;
    });
    expect(sorted).toEqual(['2023.0000', '2023.1200', '2024.0100', '2024.0300', '2024.0318', '2024.0325', '2024.1100']);
  });
});

describe('magazineIssueSortKey', () => {
  it('ranks numbered issues within a year in four digits', () => {
    expect(magazineIssueSortKey({ issueDate: '2024-01-01', precision: 'year', issueNumber: '26', issueVolume: null })).toBe('2024.0026');
    expect(magazineIssueSortKey({ issueDate: '2024-01-01', precision: 'year', issueNumber: '142', issueVolume: null })).toBe('2024.0142');
    expect(magazineIssueSortKey({ issueDate: '2024-01-01', precision: 'year', issueNumber: '12345', issueVolume: null })).toBe('2024.0000');
  });

  it('falls back to the number, then the volume, when there is no date', () => {
    expect(magazineIssueSortKey({ issueDate: null, precision: null, issueNumber: '12345', issueVolume: '3' })).toBe('12345');
    expect(magazineIssueSortKey({ issueDate: null, precision: null, issueNumber: null, issueVolume: '3' })).toBe('3');
    expect(magazineIssueSortKey({ issueDate: null, precision: null, issueNumber: null, issueVolume: null })).toBeNull();
  });
});

describe('formatMagazineIssueKey', () => {
  const issueFields = (issue: MagazineIssueParse) => ({
    issueDate: issue.issueDate,
    precision: issue.precision,
    issueNumber: issue.issueNumber,
    issueVolume: issue.issueVolume,
    kind: issue.kind,
    label: issue.label,
    issueEndDate: issue.issueEndDate,
    issueNumberEnd: issue.issueNumberEnd,
    sortKey: issue.sortKey,
  });

  it.each<[path: string, key: string]>([
    ['Harvard_Business_Review_-_NovemberDecember_2026.pdf', '2026-11 November-December'],
    ['Wired - March 2024.pdf', '2024-03'],
    ['The Economist - 2024-03-16.pdf', '2024-03-16'],
    ['Wired - 2024-W12.pdf', '2024-W12'],
    ['Wired - 2025-W01.pdf', '2025-W01'],
    ['Granta - Spring 2024.pdf', '2024-03 Spring'],
    ['Granta - Fall 2024.pdf', '2024-09 Fall'],
    ["Lapham's Quarterly - Winter 2023-24.pdf", '2023-12 Winter'],
    ['Granta - Winter 2024.pdf', '2024-01 Winter'],
    ['Wired - Q2 2024.pdf', '2024 Q2'],
    ['Wired 2024.pdf', '2024'],
    ["c't 25-2024.pdf", '2024 #25'],
    ['The MagPi - Issue 142 - June 2024.pdf', '2024-06 #142'],
    ['MagPi #142.pdf', '#142'],
    ['Nature Vol. 5 No. 3.pdf', 'Vol. 5 No. 3'],
    ['Nintendo Power/Volume 01.cbr', 'Vol. 1'],
    ['Nature - Volume 12, Issue 7 - July 2024.pdf', '2024-07 Vol. 12 No. 7'],
    ['Wired - Special Edition 2024.pdf', '2024 Special'],
    ['Wired - Best of 2023.pdf', '2023 Best of'],
    ['Wired Annual 2023.pdf', '2023 Annual'],
    ['Wired - Supplement - March 2024.pdf', '2024-03 Supplement'],
    ['Foreign Affairs - July & August 2024.pdf', '2024-07 July-August'],
    ['Wired - Dec 2024-Jan 2025.pdf', '2024-12 December-January'],
    ['Wired - Issue 7-8 2024.pdf', '2024 #7-8'],
    ['Nature Vol. 5 No. 7-8.pdf', 'Vol. 5 No. 7-8'],
    ['Wired - 2024-07 #07-08.pdf', '2024-07 #7-8'],
    ['The Economist - 8-14 Nov 2025.pdf', '2025-11-08 to 2025-11-14'],
    ['The Economist - 27 Dec 2025-2 Jan 2026.pdf', '2025-12-27 to 2026-01-02'],
  ])('%s becomes "%s" and reads back as the same issue', (path, key) => {
    const original = parseMagazinePath(path);
    expect(formatMagazineIssueKey(original)).toBe(key);

    const yearFolder = original.issueDate ? `${original.issueDate.slice(0, 4)}/` : '';
    const renamed = parseMagazinePath(`${original.magazineName}/${yearFolder}${original.magazineName} - ${key}.pdf`);
    expect(issueFields(renamed)).toEqual(issueFields(original));
    expect(renamed.magazineName).toBe(original.magazineName);
  });

  it('writes a double issue stored before its end was kept from the months its label names', () => {
    const stored = { ...parseMagazinePath('Foreign Affairs/Jan-Feb 2024.pdf'), issueEndDate: null };

    expect(formatMagazineIssueKey(stored)).toBe('2024-01 January-February');
  });

  it('has nothing to write for a file with no issue', () => {
    expect(formatMagazineIssueKey(parseMagazinePath('Some Magazine.pdf'))).toBeNull();
  });
});

describe('withArchiveFolderDate', () => {
  const dated = (path: string, folders: string[]) => withArchiveFolderDate(parseMagazinePath(path), folders);

  it('dates a volume-numbered issue from the folder holding its pages and keeps the volume order', () => {
    expect(dated('Nintendo Power/Volume 22.cbr', ['nintendo_power_022_-_1991_mar'])).toMatchObject({
      magazineName: 'Nintendo Power',
      issueDate: '1991-03-01',
      precision: 'month',
      issueVolume: '22',
      label: 'March 1991 Vol. 22',
      sortKey: '22',
    });
    expect(dated('Nintendo Power/Volume 04.cbr', ['nintendo_power_004_-_1989_jan-feb'])).toMatchObject({
      issueDate: '1989-01-01',
      label: 'January-February 1989 Vol. 4',
      sortKey: '4',
    });
    expect(dated('Nintendo Power/Volume 01.cbr', ['nintendo_power_001_-_1988_jul_aug'])).toMatchObject({
      issueDate: '1988-07-01',
      label: 'July-August 1988 Vol. 1',
      sortKey: '1',
    });
  });

  it('reads the innermost folder that names a date', () => {
    expect(dated('Nintendo Power/Volume 22.cbr', ['pages', 'np 1991-03', 'Nintendo Power'])).toMatchObject({ issueDate: '1991-03-01' });
  });

  it('orders an issue the path neither dates nor numbers by the folder date', () => {
    expect(dated('Retro Gamer/Retro Gamer scan.cbz', ['retro_gamer_-_2004_jan'])).toMatchObject({
      issueDate: '2004-01-01',
      label: 'January 2004',
      sortKey: '2004.0100',
    });
  });

  it('keeps the order of issues numbered within a year folder', () => {
    expect(dated('Retro Gamer/2004/Retro Gamer Issue 3.cbz', ['rg_2004_mar'])).toMatchObject({
      issueDate: '2004-03-01',
      precision: 'month',
      sortKey: '2004.0003',
    });
  });

  it('adds nothing when the path already has a date or no folder names one', () => {
    expect(dated('Wired/Wired - March 2024.cbz', ['wired_2024_apr'])).toBeNull();
    expect(dated('Nintendo Power/Volume 13.cbr', ['nintendo_power_013_-_mario_3_strategy'])).toBeNull();
    expect(dated('Nintendo Power/Volume 13.cbr', ['scans_2019'])).toBeNull();
    expect(dated('Nintendo Power/Volume 13.cbr', [])).toBeNull();
  });

  it('never moves an issue out of the year folder its path names', () => {
    expect(dated('Nintendo Power/1991/Nintendo Power - Vol. 22.cbr', ['nintendo_power_022_-_1992_mar'])).toBeNull();
  });

  it('renames to a file that reads back as the same issue in the same place', () => {
    const original = dated('Nintendo Power/Volume 22.cbr', ['nintendo_power_022_-_1991_mar'])!;
    const key = formatMagazineIssueKey({ ...original, source: 'embedded' });
    expect(key).toBe('Vol. 22');
    expect(formatMagazineIssueKey({ ...original, source: 'path' })).toBe('1991-03 Vol. 22');

    const renamed = dated(`Nintendo Power/1991/Nintendo Power - ${key}.cbr`, ['nintendo_power_022_-_1991_mar']);
    expect(renamed).toEqual(original);
  });
});
