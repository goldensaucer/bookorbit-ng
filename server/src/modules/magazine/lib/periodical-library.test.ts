import {
  ISSUE_PERIOD_PATTERN,
  formatMagazineIssueMonth,
  isPeriodicalLibrary,
  issuePeriodMonth,
  issuePeriodOf,
  issuePeriods,
  openingIssuePeriod,
  periodicalKindOf,
  type IssueMonths,
} from '@bookorbit/types';

import { PERIODICAL_CONTENT_TYPES_SQL } from '../../../db/periodical-library-sql';

describe('periodical libraries', () => {
  it('counts magazine and newspaper libraries, and nothing else', () => {
    expect([isPeriodicalLibrary('magazines'), isPeriodicalLibrary('newspapers')]).toEqual([true, true]);
    expect([isPeriodicalLibrary('books'), isPeriodicalLibrary(null), isPeriodicalLibrary(undefined)]).toEqual([false, false, false]);
  });

  it('names the kind of periodical a library holds', () => {
    expect(periodicalKindOf('magazines')).toBe('magazine');
    expect(periodicalKindOf('newspapers')).toBe('newspaper');
    expect([periodicalKindOf('books'), periodicalKindOf(undefined)]).toEqual([null, null]);
  });

  it('quotes both content types for the raw queries that rank a title by its issues', () => {
    expect(PERIODICAL_CONTENT_TYPES_SQL).toBe("'magazines', 'newspapers'");
  });
});

describe('issue periods', () => {
  const run: IssueMonths = {
    months: [
      { year: 2024, month: 12, count: 31 },
      { year: 2025, month: 1, count: 0 },
      { year: 2025, month: 2, count: 28 },
    ],
    undated: 2,
  };

  it('writes a month as year and two-digit month, and reads it back', () => {
    expect(issuePeriodOf(2025, 2)).toBe('2025-02');
    expect(issuePeriodMonth('2025-02')).toEqual({ year: 2025, month: 2 });
    expect([issuePeriodMonth('undated'), issuePeriodMonth('2025-13'), issuePeriodMonth(null)]).toEqual([null, null, null]);
  });

  it('accepts a real month or the undated issues as a period, and nothing else', () => {
    const accepted = ['1851-09', '2025-11', '2100-01', 'undated'];
    const refused = ['2025-13', '2025-00', '2025-1', '25-11', '2025-11-08', '2025', 'Undated', '2025-11; drop table books', ''];

    expect(accepted.every((period) => ISSUE_PERIOD_PATTERN.test(period))).toBe(true);
    expect(refused.some((period) => ISSUE_PERIOD_PATTERN.test(period))).toBe(false);
  });

  it('lists the periods that hold issues, oldest first, the undated last', () => {
    expect(issuePeriods(run)).toEqual(['2024-12', '2025-02', 'undated']);
    expect(issuePeriods({ months: [], undated: 0 })).toEqual([]);
  });

  it('opens on the latest month, or the first when listing oldest first, and on the undated issues when nothing is dated', () => {
    expect(openingIssuePeriod(run, 'desc')).toBe('2025-02');
    expect(openingIssuePeriod(run, 'asc')).toBe('2024-12');
    expect(openingIssuePeriod({ months: [], undated: 3 }, 'desc')).toBe('undated');
    expect(openingIssuePeriod({ months: [], undated: 0 }, 'desc')).toBeNull();
  });
});

describe('formatMagazineIssueMonth', () => {
  const facts = { issueNumber: null, issueVolume: null, kind: 'regular' as const, label: null, source: 'path' as const };

  it('gives the month of an issue dated to a day or a month', () => {
    expect(formatMagazineIssueMonth({ ...facts, issueDate: '2025-11-08', precision: 'day' })).toBe('11');
    expect(formatMagazineIssueMonth({ ...facts, issueDate: '2025-02-01', precision: 'month' })).toBe('02');
  });

  it('gives none for coarser dates, undated issues and runs ordered by number', () => {
    expect(formatMagazineIssueMonth({ ...facts, issueDate: '2025-01-01', precision: 'year' })).toBeNull();
    expect(formatMagazineIssueMonth({ ...facts, issueDate: '2025-11-03', precision: 'week' })).toBeNull();
    expect(formatMagazineIssueMonth({ ...facts, issueDate: null, precision: null })).toBeNull();
    expect(
      formatMagazineIssueMonth({ ...facts, issueDate: '2025-11-08', precision: 'day', issueNumber: '412' }, { orderedByNumber: true }),
    ).toBeNull();
  });
});
