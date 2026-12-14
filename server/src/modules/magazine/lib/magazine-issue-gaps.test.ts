import {
  magazineIssueLabel,
  magazineIssueSortKey,
  MAGAZINE_ISSUE_GAP_LIMIT,
  type MagazineIssueDatePrecision,
  type MagazineIssueKind,
} from '@bookorbit/types';
import { describe, expect, it } from 'vitest';

import { possibleIssueGaps, type RunIssue } from './magazine-issue-gaps';

function dated(issueDate: string, precision: MagazineIssueDatePrecision, extra: Partial<RunIssue> = {}): RunIssue {
  const facts = { issueDate, precision, issueNumber: null, issueVolume: null, ...extra };
  return { kind: 'regular', label: magazineIssueLabel(facts), seriesIndex: magazineIssueSortKey(facts), ...facts };
}

function month(year: number, monthNumber: number, extra: Partial<RunIssue> = {}): RunIssue {
  return dated(`${year}-${String(monthNumber).padStart(2, '0')}-01`, 'month', extra);
}

/** Every month from `from` to `to` (`[year, month]`, inclusive), less the ones listed. */
function months(from: [number, number], to: [number, number], without: Array<[number, number]> = []): RunIssue[] {
  const issues: RunIssue[] = [];
  for (let slot = from[0] * 12 + from[1] - 1; slot <= to[0] * 12 + to[1] - 1; slot++) {
    const year = Math.floor(slot / 12);
    const monthNumber = (slot % 12) + 1;
    if (!without.some(([y, m]) => y === year && m === monthNumber)) issues.push(month(year, monthNumber));
  }
  return issues;
}

function volume(number: number, kind: MagazineIssueKind = 'regular'): RunIssue {
  return {
    issueDate: null,
    precision: null,
    issueNumber: null,
    issueVolume: String(number),
    kind,
    label: `Vol. ${number}`,
    seriesIndex: String(number),
  };
}

function labels(issues: RunIssue[]) {
  return possibleIssueGaps(issues)?.gaps.map((gap) => [gap.year, gap.firstLabel, gap.lastLabel, gap.count]);
}

describe('possibleIssueGaps', () => {
  describe('a run ordered by number', () => {
    it('names the hole in a volume run, whatever dates some of its issues carry', () => {
      const run = [...Array.from({ length: 99 }, (_, index) => volume(index + 1)), ...Array.from({ length: 18 }, (_, index) => volume(index + 268))];
      run[20] = { ...run[20]!, issueDate: '1991-03-01', precision: 'month', label: 'March 1991 Vol. 21' };

      expect(possibleIssueGaps(run)).toEqual({ count: 168, gaps: [{ year: null, count: 168, firstLabel: 'Vol. 100', lastLabel: 'Vol. 267' }] });
    });

    it('labels issue numbers, and counts numbers within each volume on their own', () => {
      const numbered = (n: number): RunIssue => ({ ...volume(n), issueVolume: null, issueNumber: String(n), label: `#${n}` });
      const inVolume = (v: number, n: number): RunIssue => ({
        ...volume(v),
        issueNumber: String(n),
        label: `Vol. ${v} No. ${n}`,
        seriesIndex: `${v}.${String(n).padStart(4, '0')}`,
      });

      expect(labels([numbered(1), numbered(2), numbered(4)])).toEqual([[null, '#3', '#3', 1]]);
      expect(labels([inVolume(5, 1), inVolume(5, 4), inVolume(6, 1), inVolume(6, 2)])).toEqual([[null, 'Vol. 5 No. 2', 'Vol. 5 No. 3', 2]]);
    });

    it('takes a double issue numbered 7-8 as filling both numbers', () => {
      const numbered = (n: number, end?: number): RunIssue => ({
        ...volume(n),
        issueVolume: null,
        issueNumber: String(n),
        issueNumberEnd: end === undefined ? null : String(end),
        label: `#${n}`,
      });

      expect(labels([numbered(5), numbered(6), numbered(7, 8), numbered(9), numbered(11)])).toEqual([[null, '#10', '#10', 1]]);
      expect(labels([numbered(5), numbered(6), numbered(7), numbered(9), numbered(11)])).toEqual([
        [null, '#8', '#8', 1],
        [null, '#10', '#10', 1],
      ]);
    });

    it('lets specials neither fill nor open a hole, and reads one issue as nothing to go by', () => {
      expect(labels([volume(1), volume(2, 'special'), volume(3)])).toEqual([[null, 'Vol. 2', 'Vol. 2', 1]]);
      expect(possibleIssueGaps([volume(7)])).toBeNull();
    });

    it('reads a hole of more than a thousand issues as a renumbering, not a gap', () => {
      expect(possibleIssueGaps([volume(1), volume(2), volume(1500)])).toEqual({ count: 0, gaps: [] });
    });
  });

  describe('a run ordered by date', () => {
    it('names missing months, each stretch within its own year', () => {
      const run = months(
        [2020, 1],
        [2021, 12],
        [
          [2020, 4],
          [2020, 5],
          [2020, 11],
          [2020, 12],
          [2021, 1],
        ],
      );

      expect(labels(run)).toEqual([
        [2020, 'April 2020', 'May 2020', 2],
        [2020, 'November 2020', 'December 2020', 2],
        [2021, 'January 2021', 'January 2021', 1],
      ]);
      expect(possibleIssueGaps(run)?.count).toBe(5);
    });

    it('takes a double issue as covering both its months', () => {
      const run = months([2020, 1], [2020, 12], [[2020, 8]]).map((issue) =>
        issue.issueDate === '2020-07-01' ? { ...issue, label: 'July-August 2020' } : issue,
      );

      expect(possibleIssueGaps(run)).toEqual({ count: 0, gaps: [] });
    });

    it('takes a double issue by the month it ends in, whatever its label says', () => {
      const run = months([2020, 1], [2020, 12], [[2020, 8]]).map((issue) =>
        issue.issueDate === '2020-07-01' ? { ...issue, issueEndDate: '2020-08-01', label: 'Summer double' } : issue,
      );
      const yearEnd = months([2020, 1], [2021, 12], [[2021, 1]]).map((issue) =>
        issue.issueDate === '2020-12-01' ? { ...issue, issueEndDate: '2021-01-01' } : issue,
      );

      expect(possibleIssueGaps(run)).toEqual({ count: 0, gaps: [] });
      expect(possibleIssueGaps(yearEnd)).toEqual({ count: 0, gaps: [] });
    });

    it('keeps a magazine that went from every two months to monthly free of false gaps', () => {
      const bimonthly = [1, 3, 5, 7, 9, 11].map((m) => month(2019, m));
      const run = [...bimonthly, ...months([2020, 1], [2020, 12])];

      expect(possibleIssueGaps(run)).toEqual({ count: 0, gaps: [] });
      expect(labels([...bimonthly.filter((issue) => issue.issueDate !== '2019-05-01'), ...months([2020, 1], [2020, 12])])).toEqual([
        [2019, 'May 2019', 'May 2019', 1],
      ]);
    });

    it('names nothing without a rhythm to go by: too few issues, or steps that never repeat', () => {
      expect(possibleIssueGaps([month(2020, 1), month(2020, 2), month(2020, 9)])).toBeNull();
      expect(possibleIssueGaps([month(2020, 1), month(2020, 2), month(2020, 4), month(2020, 7), month(2020, 11)])).toEqual({ count: 0, gaps: [] });
    });

    it('never names issues before the first or after the last', () => {
      expect(possibleIssueGaps(months([2020, 3], [2020, 9]))).toEqual({ count: 0, gaps: [] });
    });

    it('counts seasons with winter across the new year, and quarters', () => {
      const season = (date: string) => dated(date, 'season');
      const seasons = ['2020-03-01', '2020-06-01', '2020-09-01', '2020-12-01', '2021-03-01', '2021-09-01', '2021-12-01', '2022-03-01'].map(season);
      expect(labels(seasons)).toEqual([[2021, 'Summer 2021', 'Summer 2021', 1]]);

      const quarter = (date: string) => dated(date, 'quarter');
      expect(labels(['2020-01-01', '2020-04-01', '2020-07-01', '2020-10-01', '2021-04-01', '2021-07-01'].map(quarter))).toEqual([
        [2021, 'Q1 2021', 'Q1 2021', 1],
      ]);
    });

    it('reads a weekly dated by day by its weeks, so an issue out a day early still fills its week', () => {
      const day = (date: string) => dated(date, 'day');
      const thursdays = [
        '2024-01-04',
        '2024-01-11',
        '2024-01-18',
        '2024-01-24',
        '2024-02-01',
        '2024-02-15',
        '2024-02-22',
        '2024-02-29',
        '2024-03-07',
      ];

      expect(labels(thursdays.map(day))).toEqual([[2024, '8 February 2024', '8 February 2024', 1]]);
    });

    it('names missing weeks of a weekly dated by week', () => {
      const week = (date: string) => dated(date, 'week');
      const mondays = ['2024-11-25', '2024-12-02', '2024-12-09', '2024-12-16', '2024-12-23', '2025-01-06', '2025-01-13', '2025-01-20'];

      expect(labels(mondays.map(week))).toEqual([[2025, 'Week 1, 2025', 'Week 1, 2025', 1]]);
    });

    it('reads issues always dated the 1st of the month as monthly', () => {
      const day = (date: string) => dated(date, 'day');
      const run = ['2024-01-01', '2024-02-01', '2024-03-01', '2024-04-01', '2024-06-01', '2024-07-01'].map(day);

      expect(labels(run)).toEqual([[2024, 'May 2024', 'May 2024', 1]]);
    });

    it('reads a magazine numbered afresh each year by its numbers', () => {
      const issue = (year: number, number: number) => dated(`${year}-01-01`, 'year', { issueNumber: String(number) });
      const run = [issue(2023, 25), issue(2023, 26), issue(2024, 1), issue(2024, 2), issue(2024, 5)];

      expect(labels(run)).toEqual([[2024, '2024 #3', '2024 #4', 2]]);
    });

    it('lists at most the limit of stretches but counts them all', () => {
      const run = months([1900, 1], [1999, 12]).filter((issue) => issue.issueDate!.slice(5, 7) !== '06');

      const gaps = possibleIssueGaps(run)!;
      expect(gaps.gaps).toHaveLength(MAGAZINE_ISSUE_GAP_LIMIT);
      expect(gaps.count).toBe(100);
    });
  });
});
