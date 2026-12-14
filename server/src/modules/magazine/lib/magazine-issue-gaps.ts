import {
  isMagazineIssueOrderedByNumber,
  MAGAZINE_ISSUE_GAP_LIMIT,
  magazineIssueDateLabel,
  magazineIssueLabel,
  magazineIssueMonthSpan,
  magazineIssueNumberLabel,
  magazineIssueNumberSortKey,
  magazineIssueSortKey,
  type MagazineIssue,
  type MagazineIssueDatePrecision,
  type MagazineIssueGap,
  type MagazineIssueGaps,
} from '@bookorbit/types';

/** What the gap rules read about each issue of a magazine. */
export type RunIssue = Pick<
  MagazineIssue,
  'issueDate' | 'precision' | 'issueNumber' | 'issueVolume' | 'kind' | 'label' | 'issueEndDate' | 'issueNumberEnd'
> & {
  seriesIndex: string | null;
};

/** Fewest dated issues a rhythm is read from. */
export const MIN_DATED_ISSUES = 4;
/** Steps on each side of a hole that say what rhythm the magazine keeps there. */
const RHYTHM_WINDOW = 6;
/** Times a step must repeat on one side of a hole before it counts as the rhythm there. */
const MIN_RHYTHM_EVIDENCE = 3;
/** A hole that would hold more issues than this reads as a renumbering or a long pause, not a gap. */
export const MAX_HOLE = 1000;

const DAY_MS = 86_400_000;
const SEASON_MONTHS = [3, 6, 9, 12] as const;
// Coarsest first: when precisions tie, the coarser rhythm names fewer issues.
const PRECISIONS_COARSE_FIRST: readonly MagazineIssueDatePrecision[] = ['year', 'season', 'quarter', 'month', 'week', 'day'];

type Unit = MagazineIssueDatePrecision;
export interface Rhythm {
  unit: Unit;
  /** For a weekly dated by day: the weekday its issues come out on (0 is Monday), to name a missing one by its day. */
  weekday?: number;
}
interface Slot {
  start: number;
  end: number;
}

/**
 * Issues a magazine may be missing, from the issues the library has, or null when they show no
 * numbering or rhythm to go by. Only regular issues count: a special neither fills a gap nor makes
 * one. A run ordered by number is read for holes in its numbering (per volume when issues are
 * numbered within volumes); a run ordered by date for holes in the rhythm its dates keep around
 * each hole, so a magazine that went from every two months to monthly shows no false gaps where it
 * changed. Nothing before the first issue or after the last is ever named.
 */
export function possibleIssueGaps(issues: readonly RunIssue[]): MagazineIssueGaps | null {
  const regular = issues.filter((issue) => issue.kind === 'regular');
  const byDate = regular.filter(isOrderedByDate);
  const gaps = byDate.length > 0 ? dateGaps(byDate) : numberGaps(regular.filter((issue) => isMagazineIssueOrderedByNumber(issue.seriesIndex, issue)));
  if (gaps === null) return null;
  return { count: gaps.reduce((sum, gap) => sum + gap.count, 0), gaps: gaps.slice(0, MAGAZINE_ISSUE_GAP_LIMIT) };
}

export function isOrderedByDate(issue: RunIssue): boolean {
  return issue.issueDate !== null && issue.precision !== null && issue.seriesIndex !== null && issue.seriesIndex === magazineIssueSortKey(issue);
}

function hasWholeNumber(value: string | null): value is string {
  return value !== null && /^\d+$/.test(value);
}

/** The numbers an issue fills: a double issue numbered "7-8" fills both, and what lies between. */
function numbersFilled(issue: RunIssue, first: number): number[] {
  const last = hasWholeNumber(issue.issueNumber) && hasWholeNumber(issue.issueNumberEnd ?? null) ? Number(issue.issueNumberEnd) : first;
  const count = last > first && last - first <= MAX_HOLE ? last - first + 1 : 1;
  return Array.from({ length: count }, (_, index) => first + index);
}

function numberGaps(issues: readonly RunIssue[]): MagazineIssueGap[] | null {
  const lines = new Map<string, { numbers: Set<number>; label: (number: number) => string }>();
  for (const issue of issues) {
    const key = magazineIssueNumberSortKey(issue);
    if (key === null) continue;
    const [head, tail] = key.split('.');
    const volume = tail === undefined ? null : head!;
    let line = lines.get(volume ?? '');
    if (!line) {
      const byNumber = hasWholeNumber(issue.issueNumber);
      line = {
        numbers: new Set(),
        label: (number) =>
          magazineIssueNumberLabel(byNumber || volume !== null ? String(number) : null, volume ?? (byNumber ? null : String(number)))!,
      };
      lines.set(volume ?? '', line);
    }
    for (const number of numbersFilled(issue, Number(tail ?? head))) line.numbers.add(number);
  }
  const numbered = [...lines].filter(([, line]) => line.numbers.size >= 2);
  if (numbered.length === 0) return null;

  const gaps: MagazineIssueGap[] = [];
  for (const [, line] of numbered.sort(([a], [b]) => Number(a) - Number(b))) {
    const numbers = [...line.numbers].sort((a, b) => a - b);
    for (let index = 0; index + 1 < numbers.length; index++) {
      const first = numbers[index]! + 1;
      const last = numbers[index + 1]! - 1;
      const count = last - first + 1;
      if (count < 1 || count > MAX_HOLE) continue;
      gaps.push({ year: null, count, firstLabel: line.label(first), lastLabel: line.label(last) });
    }
  }
  return gaps;
}

function dateGaps(issues: readonly RunIssue[]): MagazineIssueGap[] | null {
  if (issues.length < MIN_DATED_ISSUES) return null;
  const rhythm = rhythmOf(issues);
  if (rhythm.unit === 'year' && issues.filter((issue) => hasWholeNumber(issue.issueNumber)).length * 2 > issues.length) {
    return yearNumberGaps(issues);
  }

  const slots = mergedSlots(issues.flatMap((issue) => slotOf(issue, rhythm.unit) ?? []));
  if (slots.length < MIN_DATED_ISSUES) return null;
  const steps = slots.slice(1).map((slot, index) => slot.start - slots[index]!.start);

  const gaps: MagazineIssueGap[] = [];
  steps.forEach((_, index) => {
    const step = stepAround(steps, index);
    if (step === null) return;
    const from = slots[index]!;
    const to = slots[index + 1]!;
    const missing: number[] = [];
    for (let slot = from.start + Math.max(step, from.end - from.start + 1); slot + step <= to.start; slot += step) {
      missing.push(slot);
      if (missing.length > MAX_HOLE) return;
    }
    gaps.push(...stretchesByYear(missing, rhythm));
  });
  return gaps;
}

/** The unit the issues' rhythm is counted in: the precision most of them name, read for how they come out. */
export function rhythmOf(issues: readonly RunIssue[]): Rhythm {
  const counts = new Map<MagazineIssueDatePrecision, number>();
  for (const issue of issues) counts.set(issue.precision!, (counts.get(issue.precision!) ?? 0) + 1);
  const most = Math.max(...counts.values());
  const precision = PRECISIONS_COARSE_FIRST.find((candidate) => counts.get(candidate) === most)!;
  if (precision !== 'day') return { unit: precision };

  const days = [...new Set(issues.filter((issue) => issue.precision === 'day').map((issue) => issue.issueDate!))].sort().map(dayNumber);
  // Always the same day of the month: a monthly.
  if (new Set(days.map((day) => isoDateOfDay(day).slice(8))).size === 1) return { unit: 'month' };
  // Mostly a week or more apart: counted in weeks, so an issue out a day early or late around a holiday still fills its week.
  const gaps = days
    .slice(1)
    .map((day, index) => day - days[index]!)
    .sort((a, b) => a - b);
  if (gaps.length > 0 && gaps[Math.floor(gaps.length / 2)]! >= 6) return { unit: 'week', weekday: mostCommon(days.map((day) => (day + 3) % 7)) };
  return { unit: 'day' };
}

function mostCommon(values: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

export function dayNumber(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year!, month! - 1, day!) / DAY_MS;
}

export function isoDateOfDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Winter runs from December into the next year, so January and February belong to the winter before. */
function seasonSlot(year: number, month: number): number {
  if (month === 12) return year * 4 + 3;
  if (month < 3) return (year - 1) * 4 + 3;
  return year * 4 + Math.floor((month - 3) / 3);
}

function slotOf(issue: RunIssue, unit: Unit): Slot | null {
  const [year, month] = issue.issueDate!.split('-').map(Number) as [number, number];
  switch (unit) {
    case 'month': {
      const start = year * 12 + month - 1;
      const span =
        issue.precision === 'year' ? 12 : issue.precision === 'season' || issue.precision === 'quarter' ? 3 : magazineIssueMonthSpan(issue);
      return { start, end: start + span - 1 };
    }
    case 'season':
      return single(seasonSlot(year, month));
    case 'quarter':
      return single(year * 4 + Math.floor((month - 1) / 3));
    case 'year':
      return single(year);
    case 'week':
      // Day 0 is a Thursday, so this counts weeks from Monday.
      return issue.precision === 'week' || issue.precision === 'day' ? single(Math.floor((dayNumber(issue.issueDate!) + 3) / 7)) : null;
    case 'day':
      return issue.precision === 'day' ? single(dayNumber(issue.issueDate!)) : null;
  }
}

function single(slot: number): Slot {
  return { start: slot, end: slot };
}

function mergedSlots(slots: Slot[]): Slot[] {
  const merged: Slot[] = [];
  for (const slot of [...slots].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && last.start === slot.start) last.end = Math.max(last.end, slot.end);
    else merged.push({ ...slot });
  }
  return merged;
}

/**
 * The step the magazine keeps around the hole after `index`. Each side, read outward from the hole,
 * shows its rhythm in the first step to repeat `MIN_RHYTHM_EVIDENCE` times within `RHYTHM_WINDOW`
 * steps; a side that shows none still holds its largest step against the other. Where the two differ
 * the larger wins, so a change of rhythm is never read as missing issues. Null when neither side
 * shows one.
 */
function stepAround(steps: readonly number[], index: number): number | null {
  const sides = [steps.slice(Math.max(0, index - RHYTHM_WINDOW), index).reverse(), steps.slice(index + 1, index + 1 + RHYTHM_WINDOW)].filter(
    (side) => side.length > 0,
  );
  const evident = sides.map(evidentStep);
  if (evident.every((step) => step === null)) return null;
  return Math.max(...sides.map((side, sideIndex) => evident[sideIndex] ?? Math.max(...side)));
}

function evidentStep(nearestFirst: readonly number[]): number | null {
  const counts = new Map<number, number>();
  for (const step of nearestFirst) {
    const count = (counts.get(step) ?? 0) + 1;
    if (count >= MIN_RHYTHM_EVIDENCE) return step;
    counts.set(step, count);
  }
  return null;
}

function slotDate(slot: number, { unit, weekday }: Rhythm): string {
  switch (unit) {
    case 'month':
      return `${Math.floor(slot / 12)}-${pad(Math.floor(slot % 12) + 1)}-01`;
    case 'season':
      return `${Math.floor(slot / 4)}-${pad(SEASON_MONTHS[slot % 4]!)}-01`;
    case 'quarter':
      return `${Math.floor(slot / 4)}-${pad((slot % 4) * 3 + 1)}-01`;
    case 'year':
      return `${slot}-01-01`;
    case 'week':
      return isoDateOfDay(slot * 7 - 3 + (weekday ?? 0));
    case 'day':
      return isoDateOfDay(slot);
  }
}

/** The precision a missing issue is labelled in: a weekly dated by day is named by its day. */
function labelPrecision({ unit, weekday }: Rhythm): MagazineIssueDatePrecision {
  return unit === 'week' && weekday !== undefined ? 'day' : unit;
}

/** The year a slot's label names: an ISO week's is the year its Thursday falls in. */
function slotYear(slot: number, rhythm: Rhythm): number {
  return Number((labelPrecision(rhythm) === 'week' ? isoDateOfDay(slot * 7) : slotDate(slot, rhythm)).slice(0, 4));
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Missing slots of one hole as stretches that each stay within a year. */
export function stretchesByYear(missing: readonly number[], rhythm: Rhythm): MagazineIssueGap[] {
  const byYear: Array<{ year: number; slots: number[] }> = [];
  for (const slot of missing) {
    const year = slotYear(slot, rhythm);
    const current = byYear.at(-1);
    if (current?.year === year) current.slots.push(slot);
    else byYear.push({ year, slots: [slot] });
  }
  const label = (slot: number) => magazineIssueDateLabel(slotDate(slot, rhythm), labelPrecision(rhythm))!;
  return byYear.map(({ year, slots }) => ({ year, count: slots.length, firstLabel: label(slots[0]!), lastLabel: label(slots.at(-1)!) }));
}

/** Magazines numbered afresh each year ("2024 #25"): holes in each year's numbers. */
function yearNumberGaps(issues: readonly RunIssue[]): MagazineIssueGap[] {
  const years = new Map<number, Set<number>>();
  for (const issue of issues) {
    if (!hasWholeNumber(issue.issueNumber)) continue;
    const year = Number(issue.issueDate!.slice(0, 4));
    const numbers = years.get(year) ?? new Set<number>();
    for (const number of numbersFilled(issue, Number(issue.issueNumber))) numbers.add(number);
    years.set(year, numbers);
  }
  const label = (year: number, number: number) =>
    magazineIssueLabel({ issueDate: `${year}-01-01`, precision: 'year', issueNumber: String(number), issueVolume: null })!;
  const gaps: MagazineIssueGap[] = [];
  for (const [year, numbers] of [...years].sort(([a], [b]) => a - b)) {
    const sorted = [...numbers].sort((a, b) => a - b);
    for (let index = 0; index + 1 < sorted.length; index++) {
      const first = sorted[index]! + 1;
      const last = sorted[index + 1]! - 1;
      if (last < first || last - first + 1 > MAX_HOLE) continue;
      gaps.push({ year, count: last - first + 1, firstLabel: label(year, first), lastLabel: label(year, last) });
    }
  }
  return gaps;
}
