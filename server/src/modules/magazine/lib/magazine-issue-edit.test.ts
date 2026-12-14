import {
  formatMagazineIssueKey,
  isMagazineIssueOrderedByNumber,
  isMagazineIssuePeriodStart,
  magazineIssueLabel,
  type MagazineIssue,
  type MagazineIssueInput,
} from '@bookorbit/types';
import { describe, expect, it } from 'vitest';

import {
  bookFieldsForEditedIssue,
  editOrdersByNumber,
  manualIssueAsParse,
  readManualMagazineIssue,
  type IssueBookFields,
} from './magazine-issue-edit';
import { parseMagazinePath } from './magazine-issue-parser';

const NO_FACTS: MagazineIssueInput = { issueDate: null, precision: null, issueNumber: null, issueVolume: null, kind: 'regular', label: null };

function issue(overrides: Partial<MagazineIssue> = {}): MagazineIssue {
  return { issueDate: null, precision: null, issueNumber: null, issueVolume: null, kind: 'regular', label: null, source: 'path', ...overrides };
}

describe('isMagazineIssuePeriodStart', () => {
  it('accepts only the first day of each kind of period', () => {
    expect(isMagazineIssuePeriodStart('2024-03-15', 'day')).toBe(true);
    expect(isMagazineIssuePeriodStart('2024-03-18', 'week')).toBe(true);
    expect(isMagazineIssuePeriodStart('2024-03-19', 'week')).toBe(false);
    expect(isMagazineIssuePeriodStart('2024-03-01', 'month')).toBe(true);
    expect(isMagazineIssuePeriodStart('2024-03-02', 'month')).toBe(false);
    expect(isMagazineIssuePeriodStart('2024-06-01', 'season')).toBe(true);
    expect(isMagazineIssuePeriodStart('2024-12-01', 'season')).toBe(true);
    expect(isMagazineIssuePeriodStart('2024-04-01', 'season')).toBe(false);
    expect(isMagazineIssuePeriodStart('2024-04-01', 'quarter')).toBe(true);
    expect(isMagazineIssuePeriodStart('2024-05-01', 'quarter')).toBe(false);
    expect(isMagazineIssuePeriodStart('2024-01-01', 'year')).toBe(true);
    expect(isMagazineIssuePeriodStart('2024-03-01', 'year')).toBe(false);
  });

  it('refuses dates that do not exist or fall outside the years an issue can have', () => {
    expect(isMagazineIssuePeriodStart('2023-02-29', 'day')).toBe(false);
    expect(isMagazineIssuePeriodStart('2024-13-01', 'month')).toBe(false);
    expect(isMagazineIssuePeriodStart('1799-01-01', 'year')).toBe(false);
    expect(isMagazineIssuePeriodStart('March 2024', 'month')).toBe(false);
  });
});

describe('magazineIssueLabel', () => {
  it('reads each precision the way a scan labels it, then the numbers', () => {
    expect(magazineIssueLabel({ issueDate: '2024-03-15', precision: 'day', issueNumber: null, issueVolume: null })).toBe('15 March 2024');
    expect(magazineIssueLabel({ issueDate: '2024-03-18', precision: 'week', issueNumber: null, issueVolume: null })).toBe('Week 12, 2024');
    expect(magazineIssueLabel({ issueDate: '2024-06-01', precision: 'month', issueNumber: '142', issueVolume: null })).toBe('June 2024 #142');
    expect(magazineIssueLabel({ issueDate: '2024-03-01', precision: 'season', issueNumber: null, issueVolume: null })).toBe('Spring 2024');
    expect(magazineIssueLabel({ issueDate: '2023-12-01', precision: 'season', issueNumber: null, issueVolume: null })).toBe('Winter 2023-24');
    expect(magazineIssueLabel({ issueDate: '2024-04-01', precision: 'quarter', issueNumber: null, issueVolume: null })).toBe('Q2 2024');
    expect(magazineIssueLabel({ issueDate: '2024-01-01', precision: 'year', issueNumber: '25', issueVolume: null })).toBe('2024 #25');
    expect(magazineIssueLabel({ issueDate: null, precision: null, issueNumber: '3', issueVolume: '5' })).toBe('Vol. 5 No. 3');
    expect(magazineIssueLabel({ issueDate: null, precision: null, issueNumber: null, issueVolume: null })).toBeNull();
  });

  it('names both halves of a double issue', () => {
    const month = { issueDate: '2026-11-01', precision: 'month' as const, issueNumber: null, issueVolume: null };
    const day = { issueDate: '2025-11-08', precision: 'day' as const, issueNumber: null, issueVolume: null };

    expect(magazineIssueLabel({ ...month, issueEndDate: '2026-12-01' })).toBe('November-December 2026');
    expect(magazineIssueLabel({ ...month, issueDate: '2026-12-01', issueEndDate: '2027-01-01' })).toBe('December-January 2026-27');
    expect(magazineIssueLabel({ ...day, issueEndDate: '2025-11-14' })).toBe('8-14 November 2025');
    expect(magazineIssueLabel({ ...day, issueDate: '2025-11-29', issueEndDate: '2025-12-05' })).toBe('29 November-5 December 2025');
    expect(magazineIssueLabel({ ...month, issueNumber: '7', issueNumberEnd: '8' })).toBe('November 2026 #7-8');
    expect(magazineIssueLabel({ ...month, issueVolume: '5', issueNumber: '7', issueNumberEnd: '8' })).toBe('November 2026 Vol. 5 No. 7-8');
    // An end that does not follow its start is not a double issue.
    expect(magazineIssueLabel({ ...month, issueEndDate: '2026-10-01' })).toBe('November 2026');
  });

  it('agrees with the labels the path parser writes', () => {
    for (const path of [
      'Wired/Wired - 2024-03.pdf',
      'Economist/Economist 2024-03-15.pdf',
      'Wired/Wired Spring 2024.pdf',
      'Private Eye/2024/Private Eye 1617.pdf',
    ]) {
      const parsed = parseMagazinePath(path);
      expect(magazineIssueLabel(parsed)).toBe(parsed.label);
    }
  });
});

describe('formatMagazineIssueKey', () => {
  it('leaves the date out of a file name when the run orders the issue by number', () => {
    const numbered = issue({ issueDate: '1988-11-01', precision: 'month', issueVolume: '3', label: 'November 1988 Vol. 3', source: 'manual' });

    expect(formatMagazineIssueKey(numbered, { orderedByNumber: true })).toBe('Vol. 3');
    expect(formatMagazineIssueKey(numbered, { orderedByNumber: false })).toBe('1988-11 Vol. 3');
    expect(formatMagazineIssueKey(numbered)).toBe('1988-11 Vol. 3');
  });

  it('names a season by its month when a label someone wrote does not start with it', () => {
    expect(formatMagazineIssueKey(issue({ issueDate: '2024-06-01', precision: 'season', label: 'Big Summer Issue' }))).toBe('2024-06 Summer');
    expect(formatMagazineIssueKey(issue({ issueDate: '2024-09-01', precision: 'season', label: 'Fall 2024' }))).toBe('2024-09 Fall');
  });
});

describe('readManualMagazineIssue', () => {
  it('labels an issue from its facts when no label is given, and orders it by date', () => {
    const read = readManualMagazineIssue({ ...NO_FACTS, issueDate: '2024-02-01', precision: 'month', label: '  ' }, false);

    expect(read).toEqual({
      ok: true,
      value: {
        issue: {
          issueDate: '2024-02-01',
          precision: 'month',
          issueNumber: null,
          issueVolume: null,
          kind: 'regular',
          label: 'February 2024',
          source: 'manual',
          issueEndDate: null,
          issueNumberEnd: null,
        },
        sortKey: '2024.0200',
      },
    });
  });

  it('keeps a label someone wrote, drops leading zeros and orders a numbered run by its numbers', () => {
    const read = readManualMagazineIssue(
      { issueDate: '1988-11-01', precision: 'month', issueNumber: null, issueVolume: '003', kind: 'special', label: ' Holiday Special ' },
      true,
    );

    expect(read.ok && read.value).toEqual({
      issue: expect.objectContaining({ issueVolume: '3', kind: 'special', label: 'Holiday Special' }),
      sortKey: '3',
    });
  });

  it('stores both halves of a double issue, labelled from them', () => {
    const months = readManualMagazineIssue({ ...NO_FACTS, issueDate: '2026-11-01', precision: 'month', issueEndDate: '2026-12-01' }, false);
    const numbers = readManualMagazineIssue({ ...NO_FACTS, issueNumber: '07', issueNumberEnd: '08' }, true);

    expect(months.ok && months.value).toEqual({
      issue: expect.objectContaining({ issueEndDate: '2026-12-01', label: 'November-December 2026' }),
      sortKey: '2026.1100',
    });
    expect(numbers.ok && numbers.value).toEqual({
      issue: expect.objectContaining({ issueNumber: '7', issueNumberEnd: '8', label: '#7-8' }),
      sortKey: '7',
    });
  });

  it('refuses an end that does not follow what it ends', () => {
    const month = { ...NO_FACTS, issueDate: '2026-11-01', precision: 'month' as const };

    expect(readManualMagazineIssue({ ...month, issueEndDate: '2026-11-01' }, false).ok).toBe(false);
    expect(readManualMagazineIssue({ ...month, issueEndDate: '2026-12-15' }, false).ok).toBe(false);
    expect(readManualMagazineIssue({ ...NO_FACTS, issueEndDate: '2026-12-01' }, false).ok).toBe(false);
    expect(readManualMagazineIssue({ ...NO_FACTS, issueDate: '2026-01-01', precision: 'year', issueEndDate: '2027-01-01' }, false).ok).toBe(false);
    expect(readManualMagazineIssue({ ...NO_FACTS, issueNumber: '8', issueNumberEnd: '7' }, true).ok).toBe(false);
    expect(readManualMagazineIssue({ ...NO_FACTS, issueNumberEnd: '8' }, true).ok).toBe(false);
  });

  it('orders by date when a run ordered by number gives the issue no number', () => {
    const read = readManualMagazineIssue({ ...NO_FACTS, issueDate: '1988-11-01', precision: 'month' }, true);

    expect(read.ok && read.value.sortKey).toBe('1988.1100');
  });

  it('refuses a date without its precision, and a date that does not start its period', () => {
    expect(readManualMagazineIssue({ ...NO_FACTS, issueDate: '2024-02-01' }, false)).toEqual({
      ok: false,
      reason: expect.stringContaining('precision'),
    });
    expect(readManualMagazineIssue({ ...NO_FACTS, precision: 'month' }, false).ok).toBe(false);
    expect(readManualMagazineIssue({ ...NO_FACTS, issueDate: '2024-02-14', precision: 'month' }, false)).toEqual({
      ok: false,
      reason: 'The issue date must be the first day of its month',
    });
  });
});

describe('editOrdersByNumber', () => {
  const volumeThree = issue({ issueVolume: '3', label: 'Vol. 3' });

  it('keeps a volume-ordered run in order when one of its issues gains a date', () => {
    expect(editOrdersByNumber(false, '3', volumeThree)).toBe(true);
    expect(isMagazineIssueOrderedByNumber('3', volumeThree)).toBe(true);
  });

  it('moves an issue to its date when the rest of its magazine is ordered by date', () => {
    expect(editOrdersByNumber(true, '142', issue({ issueNumber: '142' }))).toBe(false);
  });

  it('keeps an issue that was ordered by its date on its date', () => {
    expect(editOrdersByNumber(false, '2024.0600', issue({ issueDate: '2024-06-01', precision: 'month', issueNumber: '142' }))).toBe(false);
  });

  it('orders an issue with no place yet by number, unless its magazine is dated', () => {
    expect(editOrdersByNumber(false, null, null)).toBe(true);
    expect(editOrdersByNumber(true, null, null)).toBe(false);
    expect(editOrdersByNumber(false, '7', null)).toBe(false);
  });
});

describe('manualIssueAsParse', () => {
  it('reads a hand-edited issue back in the order its series index records', () => {
    const edited = issue({ issueDate: '1988-11-01', precision: 'month', issueVolume: '3', label: 'November 1988 Vol. 3', source: 'manual' });

    expect(manualIssueAsParse(edited, 'Nintendo Power', '3')).toEqual({
      magazineName: 'Nintendo Power',
      issueDate: '1988-11-01',
      precision: 'month',
      issueNumber: null,
      issueVolume: '3',
      kind: 'regular',
      label: 'November 1988 Vol. 3',
      issueEndDate: null,
      issueNumberEnd: null,
      sortKey: '3',
    });
    expect(manualIssueAsParse(edited, 'Nintendo Power', '1988.1100').sortKey).toBe('1988.1100');
  });
});

describe('bookFieldsForEditedIssue', () => {
  const previous = issue({ issueDate: '2024-03-01', precision: 'month', label: 'March 2024' });
  const book: IssueBookFields = {
    title: 'Wired - March 2024',
    seriesName: 'Wired',
    seriesIndex: '2024.0300',
    publishedDate: '2024-03-01',
    lockedFields: [],
  };
  const next = { issue: issue({ issueDate: '2024-02-01', precision: 'month', label: 'February 2024', source: 'manual' }), sortKey: '2024.0200' };

  it('moves the series index, and the title and date that still read the previous issue', () => {
    expect(bookFieldsForEditedIssue(book, previous, next)).toEqual({
      seriesIndex: '2024.0200',
      title: 'Wired - February 2024',
      publishedDate: '2024-02-01',
    });
  });

  it('leaves a title and date someone chose, and locked fields', () => {
    expect(bookFieldsForEditedIssue({ ...book, title: 'Wired: The AI Issue', publishedDate: '2024-02-20' }, previous, next)).toEqual({
      seriesIndex: '2024.0200',
    });
    expect(bookFieldsForEditedIssue({ ...book, lockedFields: ['seriesIndex', 'title', 'publishedYear'] }, previous, next)).toEqual({});
  });

  it('gives an undated book the issue date, and moves nothing that already matches', () => {
    expect(bookFieldsForEditedIssue({ ...book, publishedDate: null }, previous, next).publishedDate).toBe('2024-02-01');
    const same = { issue: { ...previous, source: 'manual' as const }, sortKey: '2024.0300' };
    expect(bookFieldsForEditedIssue(book, previous, same)).toEqual({});
  });

  it('leaves the series index alone for a book outside any series', () => {
    expect(bookFieldsForEditedIssue({ ...book, seriesName: null }, previous, next)).toEqual({ publishedDate: '2024-02-01' });
  });
});
