import { magazineIssueSortKey, MAGAZINE_ISSUE_GAP_LIMIT } from '@bookorbit/types';

import { possibleIssueGaps, type RunIssue } from './magazine-issue-gaps';
import { possibleNewspaperIssueGaps } from './newspaper-issue-gaps';

const DAY_MS = 86_400_000;
const MONDAY_TO_SATURDAY = [0, 1, 2, 3, 4, 5];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

function issue(issueDate: string, kind: RunIssue['kind'] = 'regular', issueEndDate: string | null = null): RunIssue {
  const facts = { issueDate, precision: 'day' as const, issueNumber: null, issueVolume: null };
  return { ...facts, kind, label: null, issueEndDate, issueNumberEnd: null, seriesIndex: magazineIssueSortKey(facts) };
}

/** An issue on each of `weekdays` (0 is Monday) from `from` to `to`, less the days in `without`. */
function run(from: string, to: string, weekdays: number[], without: string[] = []): RunIssue[] {
  const issues: RunIssue[] = [];
  for (let time = Date.parse(from); time <= Date.parse(to); time += DAY_MS) {
    const weekday = (new Date(time).getUTCDay() + 6) % 7;
    if (weekdays.includes(weekday) && !without.includes(iso(time))) issues.push(issue(iso(time)));
  }
  return issues;
}

const gap = (year: number, count: number, firstLabel: string, lastLabel = firstLabel) => ({ year, count, firstLabel, lastLabel });

/** A daily skips fixed weekdays, so a missing day is named only on a weekday the paper comes out on. */
describe('possibleNewspaperIssueGaps', () => {
  it('names no Sundays for a Monday to Saturday paper, which the magazine rules would', () => {
    const issues = run('2024-01-01', '2025-11-08', MONDAY_TO_SATURDAY);

    expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 0, gaps: [] });
    expect(possibleIssueGaps(issues)!.count).toBeGreaterThan(90);
  });

  it('names a missing day, and a missing week as one stretch of the days the paper comes out on', () => {
    const week = ['2025-06-09', '2025-06-10', '2025-06-11', '2025-06-12', '2025-06-13', '2025-06-14'];
    const issues = run('2025-01-01', '2025-11-08', MONDAY_TO_SATURDAY, ['2025-03-12', ...week]);

    expect(possibleNewspaperIssueGaps(issues)).toEqual({
      count: 7,
      gaps: [gap(2025, 1, '12 March 2025'), gap(2025, 6, '9 June 2025', '14 June 2025')],
    });
  });

  it('counts only the days the paper comes out on in a long hole, and splits it where the year turns', () => {
    const lostMonth = run('2025-01-01', '2025-06-30', MONDAY_TO_SATURDAY).filter(({ issueDate }) => !issueDate!.startsWith('2025-04'));
    const overNewYear = run('2024-10-01', '2025-03-31', [0, 1, 2, 3, 4], ['2024-12-30', '2024-12-31', '2025-01-01', '2025-01-02']);

    expect(possibleNewspaperIssueGaps(lostMonth)).toEqual({ count: 26, gaps: [gap(2025, 26, '1 April 2025', '30 April 2025')] });
    expect(possibleNewspaperIssueGaps(overNewYear)).toEqual({
      count: 4,
      gaps: [gap(2024, 2, '30 December 2024', '31 December 2024'), gap(2025, 2, '1 January 2025', '2 January 2025')],
    });
  });

  it('names a day every paper skips when the run passes it once, which cannot be told from a lost issue', () => {
    const issues = run('2024-11-01', '2025-02-28', MONDAY_TO_SATURDAY, ['2024-12-25']);

    expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 1, gaps: [gap(2024, 1, '25 December 2024')] });
  });

  describe('a day the paper skips every year', () => {
    const christmas = ['2023-12-25', '2024-12-25', '2025-12-25'];
    const newYear = ['2024-01-01', '2025-01-01', '2026-01-01'];

    it('is not named once two years of the run show it', () => {
      const issues = run('2023-06-01', '2026-02-28', MONDAY_TO_SATURDAY, [...christmas, ...newYear]);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 0, gaps: [] });
    });

    it('covers a holiday of two days, and leaves a lost day beside it named', () => {
      const boxingDays = ['2023-12-26', '2024-12-26', '2025-12-26'];
      const issues = run('2023-06-01', '2026-02-28', MONDAY_TO_SATURDAY, [...christmas, ...boxingDays, '2024-12-24']);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 1, gaps: [gap(2024, 1, '24 December 2024')] });
    });

    it('is named in every year when the paper came out on it in one', () => {
      const issues = run('2023-06-01', '2026-02-28', MONDAY_TO_SATURDAY, ['2024-12-25', '2025-12-25']);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({
        count: 2,
        gaps: [gap(2024, 1, '25 December 2024'), gap(2025, 1, '25 December 2025')],
      });
    });

    it('is not read out of two lost weeks that fall on the same dates', () => {
      const weeks = ['2024-06-10', '2024-06-11', '2024-06-12', '2024-06-13', '2024-06-14', '2024-06-15'];
      const nextYear = ['2025-06-09', '2025-06-10', '2025-06-11', '2025-06-12', '2025-06-13', '2025-06-14'];
      const issues = run('2024-01-01', '2025-11-08', MONDAY_TO_SATURDAY, [...weeks, ...nextYear]);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({
        count: 12,
        gaps: [gap(2024, 6, '10 June 2024', '15 June 2024'), gap(2025, 6, '9 June 2025', '14 June 2025')],
      });
    });

    it('is left out of a longer hole around it too', () => {
      const lostWeek = ['2025-12-22', '2025-12-23', '2025-12-24', '2025-12-25', '2025-12-26', '2025-12-27'];
      const issues = run('2022-06-01', '2026-02-28', MONDAY_TO_SATURDAY, ['2023-12-25', '2024-12-25', ...lostWeek]);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 5, gaps: [gap(2025, 5, '22 December 2025', '27 December 2025')] });
    });

    it('reads 29 February by the leap years alone', () => {
      const issues = run('2019-06-01', '2025-06-30', EVERY_DAY, ['2020-02-29', '2024-02-29']);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 0, gaps: [] });
    });
  });

  describe('a holiday that moves from year to year', () => {
    const goodFridays = ['2023-04-07', '2024-03-29', '2025-04-18'];
    const easterMondays = ['2023-04-10', '2024-04-01', '2025-04-21'];

    it('is not named once two years of the run show the paper skips it: Good Friday and Easter Monday', () => {
      const issues = run('2023-01-02', '2025-11-08', MONDAY_TO_SATURDAY, [...goodFridays, ...easterMondays]);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 0, gaps: [] });
    });

    it('is named when the run passes it once', () => {
      const issues = run('2025-01-01', '2025-11-08', MONDAY_TO_SATURDAY, ['2025-04-18', '2025-04-21']);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({
        count: 2,
        gaps: [gap(2025, 1, '18 April 2025'), gap(2025, 1, '21 April 2025')],
      });
    });

    it('is named in every year when the paper came out on it in one', () => {
      const issues = run('2023-01-02', '2025-11-08', MONDAY_TO_SATURDAY, ['2024-03-29', '2025-04-18']);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({
        count: 2,
        gaps: [gap(2024, 1, '29 March 2024'), gap(2025, 1, '18 April 2025')],
      });
    });

    it('is still named where it is fixed to a weekday of a month, which lost issues of one weekday would look like', () => {
      const firstMondaysOfMay = ['2023-05-01', '2024-05-06', '2025-05-05'];
      const issues = run('2023-01-02', '2025-11-08', MONDAY_TO_SATURDAY, firstMondaysOfMay);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({
        count: 3,
        gaps: [gap(2023, 1, '1 May 2023'), gap(2024, 1, '6 May 2024'), gap(2025, 1, '5 May 2025')],
      });
    });

    it('leaves a day lost beside the holiday named', () => {
      const issues = run('2023-01-02', '2025-11-08', MONDAY_TO_SATURDAY, [...goodFridays, '2024-03-28']);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 1, gaps: [gap(2024, 1, '28 March 2024')] });
    });

    it('covers Ascension Day and Whit Monday, forty and fifty-one days after Good Friday', () => {
      const ascension = ['2024-05-09', '2025-05-29'];
      const whitMonday = ['2024-05-20', '2025-06-09'];
      const issues = run('2024-01-01', '2025-11-08', MONDAY_TO_SATURDAY, [...ascension, ...whitMonday]);

      expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 0, gaps: [] });
    });
  });

  it('names no Sundays before a paper added its Sunday edition, and a missing one after', () => {
    const issues = [...run('2025-01-01', '2025-05-31', MONDAY_TO_SATURDAY), ...run('2025-06-01', '2025-11-08', EVERY_DAY, ['2025-09-14'])];

    expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 1, gaps: [gap(2025, 1, '14 September 2025')] });
  });

  it('has a double issue fill every day it covers', () => {
    const weekdays = run('2025-01-01', '2025-03-31', [0, 1, 2, 3, 4]);
    const weekends = run('2025-01-01', '2025-03-31', [5]).map(({ issueDate }) => issue(issueDate!, 'regular', iso(Date.parse(issueDate!) + DAY_MS)));

    expect(possibleNewspaperIssueGaps([...weekdays, ...weekends])).toEqual({ count: 0, gaps: [] });
  });

  it('lets a supplement neither fill a day nor make a hole, while an edition of the paper fills its day', () => {
    const issues = run('2025-01-01', '2025-03-31', MONDAY_TO_SATURDAY, ['2025-02-12']);

    expect(possibleNewspaperIssueGaps([...issues, issue('2025-02-12', 'supplement')])!.count).toBe(1);
    expect(possibleNewspaperIssueGaps([...issues, issue('2025-02-09', 'supplement')])!.count).toBe(1);
    expect(possibleNewspaperIssueGaps([...issues, issue('2025-02-12')])!.count).toBe(0);
  });

  it('names nothing from a few scattered issues, which show no weekdays to go by', () => {
    const scattered = ['2025-01-03', '2025-01-05', '2025-01-09', '2025-01-10', '2025-01-16', '2025-01-18', '2025-01-21'].map((day) => issue(day));

    expect(possibleNewspaperIssueGaps(scattered)).toEqual({ count: 0, gaps: [] });
    expect(possibleNewspaperIssueGaps(run('2025-01-01', '2025-01-03', MONDAY_TO_SATURDAY))).toBeNull();
  });

  it('reads a very long hole as a pause, not a gap', () => {
    const issues = [...run('2015-01-01', '2015-06-30', MONDAY_TO_SATURDAY), ...run('2025-01-01', '2025-06-30', MONDAY_TO_SATURDAY)];

    expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 0, gaps: [] });
  });

  it('lists a limited number of stretches and counts them all', () => {
    const wednesdays = run('2021-01-06', '2025-12-24', [2]).map(({ issueDate }) => issueDate!);
    const everyOther = wednesdays.filter((_, index) => index % 2 === 1);
    const gaps = possibleNewspaperIssueGaps(run('2021-01-01', '2025-12-31', MONDAY_TO_SATURDAY, everyOther))!;

    expect(everyOther.length).toBeGreaterThan(MAGAZINE_ISSUE_GAP_LIMIT);
    expect(gaps.gaps).toHaveLength(MAGAZINE_ISSUE_GAP_LIMIT);
    expect(gaps.count).toBe(everyOther.length);
  });

  it('follows the magazine rules for a weekly or monthly paper', () => {
    const weekly = run('2025-01-01', '2025-06-30', [5], ['2025-03-15']);
    const monthly = ['01', '02', '04', '05', '06', '07'].map((month) => {
      const facts = { issueDate: `2025-${month}-01`, precision: 'month' as const, issueNumber: null, issueVolume: null };
      return { ...facts, kind: 'regular' as const, label: null, seriesIndex: magazineIssueSortKey(facts) };
    });

    expect(possibleNewspaperIssueGaps(weekly)).toEqual(possibleIssueGaps(weekly));
    expect(possibleNewspaperIssueGaps(weekly)).toEqual({ count: 1, gaps: [gap(2025, 1, '15 March 2025')] });
    expect(possibleNewspaperIssueGaps(monthly)).toEqual(possibleIssueGaps(monthly));
    expect(possibleNewspaperIssueGaps(monthly)!.count).toBe(1);
  });

  it('stays quick over thirty years of dailies', () => {
    const issues = run('1995-01-01', '2025-11-08', MONDAY_TO_SATURDAY, ['2010-05-05']);
    const started = performance.now();

    expect(possibleNewspaperIssueGaps(issues)).toEqual({ count: 1, gaps: [gap(2010, 1, '5 May 2010')] });
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
