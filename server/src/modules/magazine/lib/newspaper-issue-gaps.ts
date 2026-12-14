import { MAGAZINE_ISSUE_GAP_LIMIT, type MagazineIssueGap, type MagazineIssueGaps } from '@bookorbit/types';

import {
  dayNumber,
  isoDateOfDay,
  isOrderedByDate,
  MAX_HOLE,
  MIN_DATED_ISSUES,
  possibleIssueGaps,
  rhythmOf,
  stretchesByYear,
  type RunIssue,
} from './magazine-issue-gaps';

/** Days next to a hole that say which weekdays the paper comes out on there: six of each weekday. */
const WEEKDAY_WINDOW_DAYS = 42;
/** Dates of a weekday a side needs before it can say whether the paper comes out on it. */
const MIN_WEEKDAY_DATES = 3;
const WEEKDAYS = 7;
/** The most days in a row a paper is taken to skip for a holiday. */
const MAX_HOLIDAY_DAYS = 3;
/** Years a date is skipped in before it reads as a day the paper never comes out on. */
const MIN_YEARS_SKIPPED = 2;

// Day 0 is a Thursday, so this counts weekdays from Monday.
const weekdayOf = (day: number): number => (((day + 3) % WEEKDAYS) + WEEKDAYS) % WEEKDAYS;

/** Every day an issue covers: a weekend paper dated "8-9 November" fills both days. */
function daysFilled(issue: RunIssue): number[] {
  const first = dayNumber(issue.issueDate!);
  const last = issue.issueEndDate ? dayNumber(issue.issueEndDate) : first;
  const count = last > first && last - first <= MAX_HOLE ? last - first + 1 : 1;
  return Array.from({ length: count }, (_, index) => first + index);
}

/**
 * Whether the paper comes out on each weekday, going by the days from `from` to `to` that lie within
 * its run: on at least half of that weekday's dates there. Undefined for a weekday the stretch holds
 * too few dates of to say.
 */
function weekdaysShown(held: ReadonlySet<number>, from: number, to: number): (boolean | undefined)[] {
  const dates = new Array<number>(WEEKDAYS).fill(0);
  const withIssue = new Array<number>(WEEKDAYS).fill(0);
  for (let day = from; day <= to; day++) {
    dates[weekdayOf(day)]! += 1;
    if (held.has(day)) withIssue[weekdayOf(day)]! += 1;
  }
  return dates.map((count, weekday) => (count < MIN_WEEKDAY_DATES ? undefined : withIssue[weekday]! * 2 >= count));
}

const monthDayOf = (day: number): string => isoDateOfDay(day).slice(5);

/**
 * The dates, as `12-25`, the paper skips every year: missing from a short hole in at least two years,
 * and with no issue in any year of the run. A long hole is no evidence, since a lost fortnight covers
 * the same dates whenever it falls.
 */
function datesSkippedEveryYear(held: ReadonlySet<number>, holes: readonly number[][], first: number, last: number): Set<string> {
  const years = new Map<string, number>();
  for (const hole of holes) {
    if (hole.length > MAX_HOLIDAY_DAYS) continue;
    for (const day of hole) years.set(monthDayOf(day), (years.get(monthDayOf(day)) ?? 0) + 1);
  }
  const [firstYear, lastYear] = [first, last].map((day) => Number(isoDateOfDay(day).slice(0, 4))) as [number, number];
  const skipped = new Set<string>();
  for (const [date, count] of years) {
    if (count < MIN_YEARS_SKIPPED) continue;
    let everHeld = false;
    for (let year = firstYear; year <= lastYear && !everHeld; year++) {
      const day = dayNumber(`${year}-${date}`);
      // 29 February of a year without one lands on 1 March.
      everHeld = monthDayOf(day) === date && held.has(day);
    }
    if (!everHeld) skipped.add(date);
  }
  return skipped;
}

/**
 * Issues a newspaper may be missing. A paper that comes out more often than weekly skips fixed weekdays,
 * so a missing day is named only on a weekday the paper comes out on around the hole: on both sides of
 * it where both can say, so a paper that added a Sunday edition shows no missing Sundays before the
 * change. A Monday to Saturday paper has no missing Sundays. A day the paper skips every year, such as
 * 25 December, is not named once two years of the run show it (see `datesSkippedEveryYear`); a run
 * that passes the date once cannot tell it from a lost issue and names it. Weekly and monthly papers,
 * and papers ordered by number, follow the magazine rules (see `possibleIssueGaps`).
 */
export function possibleNewspaperIssueGaps(issues: readonly RunIssue[]): MagazineIssueGaps | null {
  const byDate = issues.filter((issue) => issue.kind === 'regular' && isOrderedByDate(issue));
  if (byDate.length < MIN_DATED_ISSUES || rhythmOf(byDate).unit !== 'day') return possibleIssueGaps(issues);

  const held = new Set(byDate.filter((issue) => issue.precision === 'day').flatMap(daysFilled));
  const days = [...held].sort((a, b) => a - b);
  const [first, last] = [days[0]!, days.at(-1)!];

  const holes: number[][] = [];
  for (let index = 0; index + 1 < days.length; index++) {
    const [from, to] = [days[index]!, days[index + 1]!];
    if (to - from < 2) continue;
    const before = weekdaysShown(held, Math.max(first, from - WEEKDAY_WINDOW_DAYS + 1), from);
    const after = weekdaysShown(held, to, Math.min(last, to + WEEKDAY_WINDOW_DAYS - 1));
    const comesOut = before.map((shown, weekday) => (shown ?? after[weekday]) === true && (after[weekday] ?? shown) === true);

    const missing: number[] = [];
    for (let day = from + 1; day < to && missing.length <= MAX_HOLE; day++) {
      if (comesOut[weekdayOf(day)]) missing.push(day);
    }
    if (missing.length > 0 && missing.length <= MAX_HOLE) holes.push(missing);
  }
  const skipped = datesSkippedEveryYear(held, holes, first, last);
  const gaps: MagazineIssueGap[] = holes.flatMap((hole) =>
    stretchesByYear(skipped.size > 0 ? hole.filter((day) => !skipped.has(monthDayOf(day))) : hole, { unit: 'day' }),
  );
  return { count: gaps.reduce((sum, gap) => sum + gap.count, 0), gaps: gaps.slice(0, MAGAZINE_ISSUE_GAP_LIMIT) };
}
