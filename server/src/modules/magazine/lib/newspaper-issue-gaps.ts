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
/** Days from Easter Sunday that holidays fall on: Maundy Thursday to Easter Monday, Ascension Day, Whitsun and Corpus Christi. */
const EASTER_HOLIDAY_OFFSETS: ReadonlySet<number> = new Set([-3, -2, -1, 0, 1, 39, 49, 50, 60]);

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
const yearOf = (day: number): number => Number(isoDateOfDay(day).slice(0, 4));

/** Easter Sunday of a year, by the Gregorian reckoning (Meeus, Jones and Butcher). */
function easterDay(year: number): number {
  const golden = year % 19;
  const century = Math.floor(year / 100);
  const epact = (19 * golden + century - Math.floor(century / 4) - Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3) + 15) % 30;
  const weekdayShift = (32 + 2 * (century % 4) + 2 * Math.floor((year % 100) / 4) - epact - ((year % 100) % 4)) % 7;
  const correction = Math.floor((golden + 11 * epact + 22 * weekdayShift) / 451);
  const marchDays = epact + weekdayShift - 7 * correction + 114;
  return dayNumber(`${year}-${Math.floor(marchDays / 31)}-${(marchDays % 31) + 1}`);
}

/**
 * The ways a day comes round each year, as marks a holiday can be known by: its date (`d:12-25`) and,
 * where a holiday sits there, its distance from Easter (`e:-2`, Good Friday). A holiday fixed to a
 * weekday of a month has no mark: a title missing many of one weekday would have its gaps read as one.
 */
function yearlyMarksOf(day: number): string[] {
  const fromEaster = day - easterDay(yearOf(day));
  return EASTER_HOLIDAY_OFFSETS.has(fromEaster) ? [`d:${monthDayOf(day)}`, `e:${fromEaster}`] : [`d:${monthDayOf(day)}`];
}

/** The day a mark falls on in a year, or null in a year that has none: 29 February. */
function dayOfYearlyMark(mark: string, year: number): number | null {
  const place = mark.slice(2);
  if (mark.startsWith('e:')) return easterDay(year) + Number(place);
  const day = dayNumber(`${year}-${place}`);
  // 29 February of a year without one lands on 1 March.
  return monthDayOf(day) === place ? day : null;
}

/**
 * The days the paper skips every year, as `yearlyMarksOf` names them: missing from a short hole in at
 * least two years, and with no issue in any year of the run. A holiday that moves with Easter is found
 * by the mark that moves with it, so Good Friday is a habit like 25 December. A long hole is no
 * evidence, since a lost fortnight covers the same days whenever it falls.
 */
function daysSkippedEveryYear(held: ReadonlySet<number>, holes: readonly number[][], first: number, last: number): Set<string> {
  const years = new Map<string, number>();
  for (const hole of holes) {
    if (hole.length > MAX_HOLIDAY_DAYS) continue;
    for (const day of hole) {
      for (const mark of yearlyMarksOf(day)) years.set(mark, (years.get(mark) ?? 0) + 1);
    }
  }
  const [firstYear, lastYear] = [yearOf(first), yearOf(last)];
  const skipped = new Set<string>();
  for (const [mark, count] of years) {
    if (count < MIN_YEARS_SKIPPED) continue;
    let everHeld = false;
    for (let year = firstYear; year <= lastYear && !everHeld; year++) {
      const day = dayOfYearlyMark(mark, year);
      everHeld = day !== null && held.has(day);
    }
    if (!everHeld) skipped.add(mark);
  }
  return skipped;
}

/**
 * Issues a newspaper may be missing. A paper that comes out more often than weekly skips fixed weekdays,
 * so a missing day is named only on a weekday the paper comes out on around the hole: on both sides of
 * it where both can say, so a paper that added a Sunday edition shows no missing Sundays before the
 * change. A Monday to Saturday paper has no missing Sundays. A day the paper skips every year, such as
 * 25 December or Good Friday, is not named once two years of the run show it (see `daysSkippedEveryYear`);
 * a run that passes the day once cannot tell it from a lost issue and names it. Weekly and monthly papers,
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
  const skipped = daysSkippedEveryYear(held, holes, first, last);
  const isHabit = (day: number) => yearlyMarksOf(day).some((mark) => skipped.has(mark));
  const gaps: MagazineIssueGap[] = holes.flatMap((hole) =>
    stretchesByYear(skipped.size > 0 ? hole.filter((day) => !isHabit(day)) : hole, { unit: 'day' }),
  );
  return { count: gaps.reduce((sum, gap) => sum + gap.count, 0), gaps: gaps.slice(0, MAGAZINE_ISSUE_GAP_LIMIT) };
}
