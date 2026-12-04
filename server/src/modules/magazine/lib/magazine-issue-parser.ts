import type { MagazineIssueDatePrecision, MagazineIssueKind, MagazineIssueParse } from '@bookorbit/types';

import { isPublishedYear } from '../../../common/utils/published-date.utils';

const MONTHS: ReadonlyArray<{ month: number; label: string; names: readonly string[] }> = [
  { month: 1, label: 'January', names: ['january', 'jan'] },
  { month: 2, label: 'February', names: ['february', 'feb'] },
  { month: 3, label: 'March', names: ['march', 'mar'] },
  { month: 4, label: 'April', names: ['april', 'apr'] },
  { month: 5, label: 'May', names: ['may'] },
  { month: 6, label: 'June', names: ['june', 'jun'] },
  { month: 7, label: 'July', names: ['july', 'jul'] },
  { month: 8, label: 'August', names: ['august', 'aug'] },
  { month: 9, label: 'September', names: ['september', 'sept', 'sep'] },
  { month: 10, label: 'October', names: ['october', 'oct'] },
  { month: 11, label: 'November', names: ['november', 'nov'] },
  { month: 12, label: 'December', names: ['december', 'dec'] },
];
const MONTH_BY_NAME = new Map(MONTHS.flatMap(({ month, names }) => names.map((name) => [name, month] as const)));
const MONTH_LABELS = MONTHS.map(({ label }) => label);
// Longest first, so "march" is tried before "mar".
const MONTH = `(${[...MONTH_BY_NAME.keys()].sort((a, b) => b.length - a.length).join('|')})`;

const SEASONS: Readonly<Record<string, { month: number; label: string }>> = {
  spring: { month: 3, label: 'Spring' },
  summer: { month: 6, label: 'Summer' },
  autumn: { month: 9, label: 'Autumn' },
  fall: { month: 9, label: 'Fall' },
  winter: { month: 1, label: 'Winter' },
};

// A letter or digit on either side ends a token, so "Mar" never matches inside "Market".
const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
const SEP = '[\\s,.\\-]*';
const RANGE = '\\s*(?:-|&|\\+|and|to)\\s*';
const NOT_DATE_TAIL = '(?![-./]\\d)';

const BOOK_EXTENSION_RE = /\.(?:pdf|cbz|cbr|cb7|cbt|epub|kepub|mobi|azw3?|djvu|fb2)$/i;
// Browsers save a second download of "Wired - March 2024.pdf" as "Wired - March 2024 (1).pdf".
const DOWNLOAD_COPY_RE = /\s+\(\d{1,2}\)$/;
const YEAR_FOLDER_RE = /^((?:18|19|20|21)\d{2})$/;
const GROUPING_FOLDER_RE = /^(?:(specials?)|(annuals?)|(supplements?)|extras?|one[- ]?shots?|issues?|back issues)$/i;
const TRAILING_YEAR_RE = /[\s-]*\(?(?:18|19|20|21)\d{2}\)?$/;
const GLUED_MONTHS_RE = new RegExp(`${B}${MONTH}(?=${MONTH}${E})`, 'giu');

const KIND_PATTERNS: ReadonlyArray<readonly [MagazineIssueKind, RegExp]> = [
  ['compilation', pattern(`${B}(?:best\\s+of|compilation|collection|anthology|collector'?s\\s+edition)${E}`)],
  ['annual', pattern(`${B}(?:annual|yearbook|year\\s+book)${E}`)],
  ['supplement', pattern(`${B}(?:supplement|bonus\\s+issue)${E}`)],
  ['special', pattern(`${B}special(?:\\s+(?:edition|issue))?${E}`)],
];

interface DateHit {
  date: string;
  precision: MagazineIssueDatePrecision;
  label: string;
  /** Set when the token was "issue N of year Y" rather than a month. */
  issueNumber?: string;
}

/** The text being parsed; claimed tokens are blanked out so later patterns cannot reuse them. */
interface Scan {
  work: string;
  firstTokenAt: number;
}

function pattern(source: string): RegExp {
  return new RegExp(source, 'giu');
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function isIssueYear(year: number): boolean {
  return isPublishedYear(year) && year >= 1800 && year <= 2199;
}

function isValidDay(year: number, month: number, day: number): boolean {
  if (!isIssueYear(year) || month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthOf(name: string): number | undefined {
  return MONTH_BY_NAME.get(name.toLowerCase());
}

function monthDate(year: number, month: number, label: string, precision: MagazineIssueDatePrecision = 'month'): DateHit | null {
  return isIssueYear(year) && month >= 1 && month <= 12 ? { date: isoDate(year, month, 1), precision, label } : null;
}

function dayDate(year: number, month: number, day: number): DateHit | null {
  return isValidDay(year, month, day)
    ? { date: isoDate(year, month, day), precision: 'day', label: `${day} ${MONTH_LABELS[month - 1]} ${year}` }
    : null;
}

function isoWeekDate(year: number, week: number): DateHit | null {
  if (!isIssueYear(year) || week < 1 || week > 53) return null;
  const day = 86_400_000;
  const jan4 = Date.UTC(year, 0, 4);
  const weekOneMonday = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * day;
  // 28 December always falls in the last ISO week of its year, so week 53 exists only when it lands there.
  const lastWeek = Math.floor((Date.UTC(year, 11, 28) - weekOneMonday) / (7 * day)) + 1;
  if (week > lastWeek) return null;
  const monday = new Date(weekOneMonday + (week - 1) * 7 * day);
  return {
    date: isoDate(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate()),
    precision: 'week',
    label: `Week ${week}, ${year}`,
  };
}

function blank(scan: Scan, start: number, length: number): void {
  scan.work = scan.work.slice(0, start) + ' '.repeat(length) + scan.work.slice(start + length);
  scan.firstTokenAt = Math.min(scan.firstTokenAt, start);
}

/** Claims the first match that `read` accepts; invalid matches (month 13) are skipped, not claimed. */
function claimFirst<T>(scan: Scan, re: RegExp, read: (groups: string[]) => T | null): T | null {
  for (const match of scan.work.matchAll(re)) {
    const value = read(match.slice(1));
    if (value !== null && value !== undefined) {
      blank(scan, match.index, match[0].length);
      return value;
    }
  }
  return null;
}

function claimLast<T>(scan: Scan, re: RegExp, read: (groups: string[]) => T | null): T | null {
  const matches = [...scan.work.matchAll(re)].reverse();
  for (const match of matches) {
    const value = read(match.slice(1));
    if (value !== null && value !== undefined) {
      blank(scan, match.index, match[0].length);
      return value;
    }
  }
  return null;
}

function cleanSegment(segment: string): string {
  let text = segment
    .normalize('NFC')
    .replace(/_+/g, ' ')
    .replace(/[‒-―−]/g, '-');
  // Dot-separated release names ("Harvard.Business.Review.2026.11") keep only dots between digits.
  if (!/\s/.test(text) && (text.match(/\./g)?.length ?? 0) >= 2) {
    text = text.replace(/(?<!\d)\.|\.(?!\d)/g, ' ');
  }
  return text.replace(GLUED_MONTHS_RE, '$1-').replace(/\s+/g, ' ').trim();
}

function claimNumbers(scan: Scan): { issueNumber: string | null; issueVolume: string | null } {
  const volumeAndNumber = claimFirst(
    scan,
    pattern(`${B}vol(?:ume)?\\.?\\s*(\\d{1,4})\\s*[,.\\-]?\\s*(?:no|nr|n[°º]|issue|iss|#)\\.?\\s*(\\d{1,5})${E}${NOT_DATE_TAIL}`),
    ([volume, number]) => ({ volume, number }),
  );
  if (volumeAndNumber) return { issueVolume: String(Number(volumeAndNumber.volume)), issueNumber: String(Number(volumeAndNumber.number)) };

  // "No. 3-2024" is issue 3 of 2024: the year is left in place for the date pass.
  const yearTail = `(?=\\s*[-/]\\s*(?:18|19|20|21)\\d{2}${E})`;
  const number =
    claimFirst(
      scan,
      pattern(`${B}(?:issue|iss|number|no|nr|n[°º])\\.?\\s*#?\\s*(\\d{1,5})${E}(?:${yearTail}|${NOT_DATE_TAIL})`),
      ([value]) => value,
    ) ?? claimFirst(scan, pattern(`#\\s*(\\d{1,5})${E}${NOT_DATE_TAIL}`), ([value]) => value);
  const volume = claimFirst(scan, pattern(`${B}vol(?:ume)?\\.?\\s*(\\d{1,4})${E}${NOT_DATE_TAIL}`), ([value]) => value);
  return {
    issueNumber: number === null ? null : String(Number(number)),
    issueVolume: volume === null ? null : String(Number(volume)),
  };
}

function claimKind(scan: Scan): MagazineIssueKind | null {
  for (const [kind, re] of KIND_PATTERNS) {
    if (claimFirst(scan, re, () => true)) return kind;
  }
  return null;
}

function claimDate(scan: Scan, folderYear: number | null, hasIssueNumber: boolean): DateHit | null {
  const year = (value: string) => Number(value);
  const attempts: Array<() => DateHit | null> = [
    () => claimFirst(scan, pattern(`${B}(\\d{4})[-\\s]?W(\\d{1,2})${E}`), ([y, w]) => isoWeekDate(year(y), Number(w))),
    () => claimFirst(scan, pattern(`${B}(?:week|wk)\\.?\\s*(\\d{1,2})${SEP}(\\d{4})${E}`), ([w, y]) => isoWeekDate(year(y), Number(w))),
    () => claimFirst(scan, pattern(`${B}(\\d{4})${SEP}(?:week|wk)\\.?\\s*(\\d{1,2})${E}`), ([y, w]) => isoWeekDate(year(y), Number(w))),
    () => claimFirst(scan, pattern(`${B}(\\d{4})[-._ ](\\d{1,2})[-._ ](\\d{1,2})${E}`), ([y, m, d]) => dayDate(year(y), Number(m), Number(d))),
    // The renamed forms `formatMagazineIssueKey` writes: "2026-11 November-December" and "2023-12 Winter".
    () =>
      claimFirst(scan, pattern(`${B}(\\d{4})[-._ ](\\d{1,2})\\s+${MONTH}\\.?${RANGE}${MONTH}${E}`), ([y, m, from, to]) =>
        monthOf(from) === Number(m) ? monthRange(year(y), from, to) : null,
      ),
    () =>
      claimFirst(scan, pattern(`${B}(\\d{4})[-._ ](\\d{1,2})\\s+(spring|summer|autumn|fall|winter)${E}`), ([y, m, name]) =>
        keyedSeasonDate(name, year(y), Number(m)),
      ),
    () =>
      claimFirst(scan, pattern(`${B}(\\d{1,2})[-._ ](\\d{1,2})[-._ ](\\d{4})${E}`), ([first, second, y]) => {
        const [day, month] = Number(second) > 12 && Number(first) <= 12 ? [Number(second), Number(first)] : [Number(first), Number(second)];
        return dayDate(year(y), month, day);
      }),
    () =>
      claimFirst(scan, pattern(`${B}(\\d{1,2})(?:st|nd|rd|th)?[\\s.\\-]+${MONTH}\\.?${SEP}(\\d{4})${E}`), ([d, m, y]) =>
        dayDate(year(y), monthOf(m) ?? 0, Number(d)),
      ),
    () =>
      claimFirst(scan, pattern(`${B}${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s+(\\d{4})${E}`), ([m, d, y]) =>
        dayDate(year(y), monthOf(m) ?? 0, Number(d)),
      ),
    () => claimFirst(scan, pattern(`${B}${MONTH}\\.?${RANGE}${MONTH}\\.?${SEP}(\\d{4})${E}`), ([from, to, y]) => monthRange(year(y), from, to)),
    () => claimFirst(scan, pattern(`${B}(\\d{4})${SEP}${MONTH}\\.?${RANGE}${MONTH}${E}`), ([y, from, to]) => monthRange(year(y), from, to)),
    () =>
      claimFirst(scan, pattern(`${B}${MONTH}\\.?${SEP}(\\d{4})${E}`), ([m, y]) => {
        const month = monthOf(m) ?? 0;
        return monthDate(year(y), month, `${MONTH_LABELS[month - 1]} ${y}`);
      }),
    () =>
      claimFirst(scan, pattern(`${B}(\\d{4})${SEP}${MONTH}${E}`), ([y, m]) => {
        const month = monthOf(m) ?? 0;
        return monthDate(year(y), month, `${MONTH_LABELS[month - 1]} ${y}`);
      }),
    () =>
      claimFirst(scan, pattern(`${B}(spring|summer|autumn|fall|winter)${SEP}(\\d{4})(?:\\s*[-/]\\s*(\\d{4}|\\d{2}))?${E}`), ([name, y, end]) =>
        seasonDate(name, year(y), end),
      ),
    () => claimFirst(scan, pattern(`${B}Q([1-4])${SEP}(\\d{4})${E}`), ([q, y]) => quarterDate(year(y), Number(q))),
    () => claimFirst(scan, pattern(`${B}(\\d{4})${SEP}Q([1-4])${E}`), ([y, q]) => quarterDate(year(y), Number(q))),
    () =>
      claimFirst(scan, pattern(`${B}(\\d{4})[-._ ](\\d{1,2})${E}`), ([y, m]) => monthDate(year(y), Number(m), `${MONTH_LABELS[Number(m) - 1]} ${y}`)),
    () =>
      claimFirst(scan, pattern(`${B}(\\d{1,2})[-._ ](\\d{4})${E}`), ([first, y]) => {
        const value = Number(first);
        if (value >= 1 && value <= 12) return monthDate(year(y), value, `${MONTH_LABELS[value - 1]} ${y}`);
        if (value > 12 && !hasIssueNumber && isIssueYear(year(y))) {
          return { date: isoDate(year(y), 1, 1), precision: 'year', label: y, issueNumber: String(value) };
        }
        return null;
      }),
    () =>
      folderYear === null
        ? null
        : claimFirst(scan, pattern(`${B}${MONTH}${E}`), ([m]) => {
            const month = monthOf(m) ?? 0;
            return monthDate(folderYear, month, `${MONTH_LABELS[month - 1]} ${folderYear}`);
          }),
    () =>
      claimLast(scan, pattern(`${B}(\\d{4})${E}`), ([y]) =>
        isIssueYear(year(y)) ? { date: isoDate(year(y), 1, 1), precision: 'year', label: y } : null,
      ),
  ];
  for (const attempt of attempts) {
    const hit = attempt();
    if (hit) return hit;
  }
  return folderYear === null ? null : { date: isoDate(folderYear, 1, 1), precision: 'year', label: String(folderYear) };
}

function monthRange(year: number, fromName: string, toName: string): DateHit | null {
  const from = monthOf(fromName);
  const to = monthOf(toName);
  if (!from || !to || to === from) return null;
  return monthDate(year, from, `${MONTH_LABELS[from - 1]}-${MONTH_LABELS[to - 1]} ${year}`);
}

function keyedSeasonDate(name: string, year: number, month: number): DateHit | null {
  if (name.toLowerCase() === 'winter' && month === 12) return seasonDate(name, year, String(year + 1));
  const hit = seasonDate(name, year, undefined);
  return hit && Number(hit.date.slice(5, 7)) === month ? hit : null;
}

function seasonDate(name: string, year: number, end: string | undefined): DateHit | null {
  const season = SEASONS[name.toLowerCase()];
  if (!season) return null;
  if (end !== undefined) {
    const endYear = end.length === 2 ? Math.floor(year / 100) * 100 + Number(end) : Number(end);
    if (endYear !== year + 1) return null;
    const month = name.toLowerCase() === 'winter' ? 12 : season.month;
    return monthDate(year, month, `${season.label} ${year}-${String(endYear).slice(-2)}`, 'season');
  }
  return monthDate(year, season.month, `${season.label} ${year}`, 'season');
}

function quarterDate(year: number, quarter: number): DateHit | null {
  return monthDate(year, (quarter - 1) * 3 + 1, `Q${quarter} ${year}`, 'quarter');
}

function folderFacts(folders: string[]): { name: string | null; year: number | null; kind: MagazineIssueKind | null } {
  let name: string | null = null;
  let year: number | null = null;
  let kind: MagazineIssueKind | null = null;
  for (const raw of [...folders].reverse()) {
    const folder = cleanSegment(raw);
    const yearMatch = YEAR_FOLDER_RE.exec(folder);
    if (yearMatch) {
      year ??= Number(yearMatch[1]);
      continue;
    }
    const grouping = GROUPING_FOLDER_RE.exec(folder);
    if (grouping) {
      kind ??= grouping[1] ? 'special' : grouping[2] ? 'annual' : grouping[3] ? 'supplement' : null;
      continue;
    }
    const withoutYear = folder.replace(TRAILING_YEAR_RE, '').trim();
    if (withoutYear) {
      name = withoutYear;
      break;
    }
  }
  return { name, year: year !== null && isIssueYear(year) ? year : null, kind };
}

function issueLabel(date: DateHit | null, issueNumber: string | null, issueVolume: string | null): string | null {
  const numberLabel =
    issueVolume && issueNumber
      ? `Vol. ${issueVolume} No. ${issueNumber}`
      : issueNumber
        ? `#${issueNumber}`
        : issueVolume
          ? `Vol. ${issueVolume}`
          : null;
  return [date?.label, numberLabel].filter(Boolean).join(' ') || null;
}

/**
 * Series indexes sort as [whole, fraction] with both parts compared as numbers, so the fraction is
 * always four digits: `2024.0300` (March) sorts before `2024.0318` (a week) and `2024.1100`.
 */
export function magazineIssueSortKey(issue: Pick<MagazineIssueParse, 'issueDate' | 'precision' | 'issueNumber' | 'issueVolume'>): string | null {
  if (issue.issueDate && issue.precision) {
    const [year, month, day] = issue.issueDate.split('-');
    if (issue.precision === 'year') {
      const number = Number(issue.issueNumber);
      const position = Number.isInteger(number) && number >= 1 && number <= 9999 ? String(number).padStart(4, '0') : '0000';
      return `${year}.${position}`;
    }
    return `${year}.${month}${issue.precision === 'day' || issue.precision === 'week' ? day : '00'}`;
  }
  const number = issue.issueNumber && /^\d+$/.test(issue.issueNumber) ? issue.issueNumber : null;
  const volume = issue.issueVolume && /^\d+$/.test(issue.issueVolume) ? issue.issueVolume : null;
  if (number && volume && number.length <= 4) return `${volume}.${number.padStart(4, '0')}`;
  return number ?? volume;
}

/**
 * Adds the date that a folder inside an issue's archive names (`nintendo_power_022_-_1991_mar`) to an
 * issue whose path gave none finer than a year. A year-only folder date is ignored: it is as likely the
 * year of the scan. When the path numbers the issue, the number keeps deciding the order, so a run
 * where only some files carry a date still sorts as one run. Returns null when no folder adds a date.
 */
export function withArchiveFolderDate(issue: MagazineIssueParse, folders: readonly string[]): MagazineIssueParse | null {
  if (issue.precision !== null && issue.precision !== 'year') return null;
  const pathYear = issue.precision === 'year' && issue.issueDate ? issue.issueDate.slice(0, 4) : null;
  for (const folder of folders) {
    const text = cleanSegment(folder);
    const date = claimDate({ work: text, firstTokenAt: text.length }, null, true);
    if (!date || date.precision === 'year' || (pathYear !== null && date.date.slice(0, 4) !== pathYear)) continue;
    const dated: MagazineIssueParse = {
      ...issue,
      issueDate: date.date,
      precision: date.precision,
      label: issueLabel(date, issue.issueNumber, issue.issueVolume),
    };
    const undated = { ...issue, issueDate: null, precision: null };
    dated.sortKey =
      issue.issueNumber !== null ? issue.sortKey : issue.issueVolume !== null ? magazineIssueSortKey(undated) : magazineIssueSortKey(dated);
    return dated;
  }
  return null;
}

/**
 * Reads a magazine issue from its path relative to the library folder. Folders name the magazine; the
 * file name gives the issue date, number and kind. Pure and synchronous: safe to run per file in a scan.
 */
export function parseMagazinePath(relativePath: string): MagazineIssueParse {
  const segments = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  const fileName = (segments.pop() ?? '').replace(BOOK_EXTENSION_RE, '').replace(DOWNLOAD_COPY_RE, '');
  const folder = folderFacts(segments);

  const text = cleanSegment(fileName);
  const scan: Scan = { work: text, firstTokenAt: text.length };
  const numbers = claimNumbers(scan);
  const kind = claimKind(scan) ?? folder.kind ?? 'regular';
  const date = claimDate(scan, folder.year, numbers.issueNumber !== null);
  // "Private Eye 1617": a bare number ending the name is the issue, unless a finer date already places it.
  const trailingNumber =
    numbers.issueNumber === null && date?.issueNumber === undefined && (date === null || date.precision === 'year')
      ? claimLast(scan, pattern(`${B}(\\d{1,5})${E}(?=[\\s)\\]]*$)`), ([value]) => String(Number(value)))
      : null;
  const issueNumber = numbers.issueNumber ?? date?.issueNumber ?? trailingNumber;

  const prefix = text
    .slice(0, scan.firstTokenAt)
    .replace(/[\s\-:,;([]+$/u, '')
    .trim();
  const parse: MagazineIssueParse = {
    magazineName: folder.name ?? (prefix || null),
    issueDate: date?.date ?? null,
    precision: date?.precision ?? null,
    issueNumber,
    issueVolume: numbers.issueVolume,
    kind,
    label: issueLabel(date, issueNumber, numbers.issueVolume),
    sortKey: null,
  };
  parse.sortKey = magazineIssueSortKey(parse);
  return parse;
}
