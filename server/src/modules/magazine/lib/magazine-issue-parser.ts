import {
  foldWord,
  ISSUE_MONTHS,
  ISSUE_SEASONS,
  ISSUE_VOLUME_MARKERS,
  ISSUE_WEEK_WORDS,
  isMagazineIssueEnd,
  isMagazineIssueNumberEnd,
  isNewspaperSupplementName,
  magazineIssueEditionKey,
  MAGAZINE_ISSUE_EDITION_MAX_LENGTH,
  MAGAZINE_ISSUE_EDITION_PATTERN,
  MAGAZINE_ISSUE_EDITION_SEPARATOR,
  MAGAZINE_ISSUE_NUMBER_PATTERN,
  magazineIssueDateLabel,
  magazineIssueNumberLabel,
  magazineIssueSortKey,
  parseIssueDate,
  readIssuePath,
  type IssueDate,
  type IssueNameReading,
  type IssueNameShape,
  type IssueNaming,
  type MagazineIssueDatePrecision,
  type MagazineIssueKind,
  type MagazineIssueParse,
  type PeriodicalKind,
} from '@bookorbit/types';

export { magazineIssueSortKey };

/**
 * How a name that can be read two ways is read when the title's other names prove nothing: a lone number
 * beside a year is its month, a lone number below a year folder is the issue, and the day comes first in
 * "05.03.2024". A name that only one way fits keeps that way: "25-2024" is issue 25, "03-25-2024" 25 March.
 * A newspaper issue is a day, so its names read as dates: the number below a year folder is a month too.
 */
const NAMING: Readonly<Record<PeriodicalKind, IssueNaming>> = {
  magazine: { 'NN-YYYY': 'month', 'YYYY-NN': 'month', 'YYYY/NN': 'issue', 'NN-NN-YYYY': 'day-first', 'YYYY-NN-NN': 'day' },
  newspaper: { 'NN-YYYY': 'month', 'YYYY-NN': 'month', 'YYYY/NN': 'month', 'NN-NN-YYYY': 'day-first', 'YYYY-NN-NN': 'day' },
};

/**
 * The shapes a newspaper's other names may settle: only whether the day or the month comes first. A
 * "2024-13" beside it never makes "2024-03" an issue number, nor is "2025-07-08" ever July-August.
 */
const NEWSPAPER_SHAPES_SETTLED_BY_NAMES: readonly IssueNameShape[] = ['NN-NN-YYYY'];

/** Where the year sits in a newspaper's six-digit day: "251108" as 8 November 2025, or "081125" with it last. */
export type SixDigitOrder = 'year-first' | 'year-last';

/**
 * What is known of a title beyond one name: what its names prove about the shared two-way shapes, and
 * for a newspaper the order of its six-digit days and the kinds its hand-edited issues give its editions.
 */
export interface IssueNamingProof extends IssueNaming {
  sixDigits?: SixDigitOrder;
  /** The kind of the title's files named by an edition, by `magazineIssueEditionKey`: "sport" a supplement. */
  editionKinds?: Readonly<Record<string, MagazineIssueKind>>;
  /** The library's own words for sections that are supplements, as `newspaperSectionKeys` gives them. */
  sectionKeys?: readonly string[];
}

/**
 * A six-digit day in a newspaper's file name that no year folder settles: the day each order reads it as,
 * `YYYY-MM-DD`, or null where that order gives no real day.
 */
export type SixDigitName = Readonly<Record<SixDigitOrder, string | null>>;

/** The month a season issue is dated here, by the month the name reader files that season under. */
const SEASON_START_MONTHS: Readonly<Record<number, number>> = { 1: 1, 4: 3, 7: 6, 10: 9 };

// A letter or digit on either side ends a token, so "Mar" never matches inside "Market".
const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';

const anyOf = (words: ReadonlySet<string>): string => [...words].join('|');
const WEEK_RE = new RegExp(`(?:${B}(?:${anyOf(ISSUE_WEEK_WORDS)})\\.?[\\s._-]*|(?<!\\p{L})w)0*(\\d{1,2})${E}`, 'gu');
const VOLUME_RE = new RegExp(`${B}(?:${anyOf(ISSUE_VOLUME_MARKERS)})\\.?\\s*0*(\\d{1,9})${E}`, 'gu');
const QUARTER_LABEL_RE = /^Q([1-4])(?![\p{L}\p{N}])/u;
const RENAMED_MONTHS_RE = /(?<!\d)(\d{4})[-._ ](\d{1,2})\s+(\p{L}+\.?\s*[-&+]\s*\p{L}+)/u;

const BOOK_EXTENSION_RE = /\.(?:pdf|cbz|cbr|cb7|cbt|epub|kepub|mobi|azw3?|djvu|fb2)$/i;
// Browsers save a second download of "Wired - March 2024.pdf" as "Wired - March 2024 (1).pdf".
const DOWNLOAD_COPY_RE = /\s+\(\d{1,2}\)$/;
const YEAR_FOLDER_RE = /^(?:18|19|20|21)\d{2}$/;
const MONTH_FOLDER_RE = /^(?:0[1-9]|1[0-2])$/;
const MONTH_DAY_FILE_RE = /^(\d{2})(\d{2})(\.[^./]+)?$/;
// A day file that also names its edition: "1108 Sport.pdf" below a year folder, "08 Sport.pdf" below a month folder.
const MONTH_DAY_WORDS_FILE_RE = /^(\d{2})(\d{2})(?=[\s._-]+\p{L})/u;
const DAY_WORDS_FILE_RE = /^(\d{2})(?=[\s._-]+\p{L})/u;
const DAY_MONTH_YEAR_RUN_RE = /(?<!\d)(\d{2})(\d{2})((?:18|19|20|21)\d{2})(?!\d)/g;
const SIX_DIGIT_RUN_RE = /(?<!\d)(\d{2})(\d{2})(\d{2})(?!\d)/gu;
const YEAR_OR_LONGER_RUN_RE = /(?<!\d)(?:(?:18|19|20|21)\d{2}|\d{7,})(?!\d)/;
const NUMBER_MARKER_BEFORE_RE = /(?:#|\b(?:no|nr|num|issue|vol|volume)\.?)\s*$/iu;
const EDITION_EDGE_RE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu;
/** Words dropped off the end of a name looking for where its date ends; an edition is a few words, never a sentence. */
const EDITION_MAX_WORDS = 10;
const GROUPING_FOLDER_RE = /^(?:(specials?)|(annuals?)|(supplements?)|extras?|one[- ]?shots?|issues?|back issues)$/i;

const KIND_PATTERNS: ReadonlyArray<readonly [MagazineIssueKind, RegExp]> = [
  ['compilation', pattern(`${B}(?:best\\s+of|compilation|collection|anthology|collector'?s\\s+edition)${E}`)],
  ['annual', pattern(`${B}(?:annual|yearbook|year\\s+book)${E}`)],
  ['supplement', pattern(`${B}(?:supplement|bonus\\s+issue)${E}`)],
  ['special', pattern(`${B}special(?:\\s+(?:edition|issue))?${E}`)],
];

interface IssueDateReading {
  date: string;
  precision: MagazineIssueDatePrecision;
  label: string;
  /** Where a double issue ends, as an issue stores it. */
  endDate: string | null;
}

interface IssueNumbers {
  issueNumber: string | null;
  issueVolume: string | null;
  issueNumberEnd: string | null;
}

function pattern(source: string): RegExp {
  return new RegExp(source, 'iu');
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
  return text.replace(/\s+/g, ' ').trim();
}

/** "novemberdecember" is two months run together; the name reader splits them only at a capital letter. */
function splitGluedMonths(text: string): string {
  return text.replace(/\p{L}{6,}/gu, (word) => {
    for (let at = 3; at <= word.length - 3; at++) {
      if (ISSUE_MONTHS.has(foldWord(word.slice(0, at))) && ISSUE_MONTHS.has(foldWord(word.slice(at)))) {
        return `${word.slice(0, at)}-${word.slice(at)}`;
      }
    }
    return word;
  });
}

function isRealDay(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** The latest year ending in these two digits that is not in the future: 87 is 1987, 25 is 2025. */
function fullYearOf(twoDigits: number): number {
  const thisYear = new Date().getUTCFullYear();
  const century = Math.floor(thisYear / 100) * 100;
  return century + twoDigits <= thisYear ? century + twoDigits : century - 100 + twoDigits;
}

const isoDayOf = (year: number, month: number, day: number): string => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** Year last reads day first where that is a real day, the way "08-11-2025" reads on its own. */
function sixDigitDays(first: number, middle: number, last: number): SixDigitName {
  const [early, late] = [fullYearOf(first), fullYearOf(last)];
  const yearLast = isRealDay(late, middle, first)
    ? isoDayOf(late, middle, first)
    : isRealDay(late, first, middle)
      ? isoDayOf(late, first, middle)
      : null;
  return { 'year-first': isRealDay(early, middle, last) ? isoDayOf(early, middle, last) : null, 'year-last': yearLast };
}

/** The folder nearest the file that names a year, as that year. */
function yearFolderOf(folders: readonly string[]): number | null {
  for (let index = folders.length - 1; index >= 0; index--) {
    const folder = cleanSegment(folders[index]!);
    if (YEAR_FOLDER_RE.test(folder)) return Number(folder);
  }
  return null;
}

/** The one run of six digits in a file name that can be a day: none beside a year or a longer number, or after "No.". */
function sixDigitRunOf(file: string): RegExpMatchArray | null {
  const runs = [...file.matchAll(SIX_DIGIT_RUN_RE)];
  if (runs.length !== 1 || YEAR_OR_LONGER_RUN_RE.test(file)) return null;
  return NUMBER_MARKER_BEFORE_RE.test(file.slice(0, runs[0]!.index)) ? null : runs[0]!;
}

/**
 * A six-digit day written the way the name reader reads a day. A year folder above says which pair is the
 * year. Without one, an order only one reading fits stands, and `order` (what the title's other names
 * prove) settles a name that fits both. Year last becomes "08-11-2025", which then reads day first unless
 * the title's names prove the month comes first. Null when nothing settles the digits.
 */
function spellSixDigits(run: RegExpMatchArray, folderYear: number | null, order: SixDigitOrder | undefined): string | null {
  const [, a, b, c] = run as unknown as [string, string, string, string];
  const [first, middle, last] = [Number(a), Number(b), Number(c)];
  if (folderYear !== null) {
    const ending = folderYear % 100;
    if (first === ending && isRealDay(folderYear, middle, last)) return `${folderYear}-${b}-${c}`;
    if (last === ending && (isRealDay(folderYear, middle, first) || isRealDay(folderYear, first, middle))) return `${a}-${b}-${folderYear}`;
    return null;
  }
  const days = sixDigitDays(first, middle, last);
  const settled = days['year-first'] && days['year-last'] ? order : days['year-first'] ? 'year-first' : days['year-last'] ? 'year-last' : undefined;
  if (settled === 'year-first') return `${fullYearOf(first)}-${b}-${c}`;
  if (settled === 'year-last') return `${a}-${b}-${fullYearOf(last)}`;
  return null;
}

/** A newspaper file's six-digit day that only the title's other names can settle or confirm; null when it has none. */
export function sixDigitNameOf(relativePath: string): SixDigitName | null {
  const folders = relativePath.replace(/\\/g, '/').split('/');
  const run = sixDigitRunOf(folders.pop() ?? '');
  if (!run || yearFolderOf(folders) !== null) return null;
  return sixDigitDays(Number(run[1]), Number(run[2]), Number(run[3]));
}

/**
 * A newspaper's compact days, written the way the name reader reads a day. Four digits below a year folder
 * are a month and day ("2025/1108" becomes "2025/11/08"), the day first when only that is a real day, and
 * may be followed by the edition ("2025/1108 Sport", "2025/11/08 Sport"). Eight digits that are no year,
 * month and day are day, month and year ("08112025" becomes "08-11-2025"), which the reader then reads day
 * first unless the title's other names prove the month comes first. Six digits are spelled out where a
 * year folder or `sixDigits` settles them (see `spellSixDigits`).
 */
function spellOutNewspaperDays(path: string, sixDigits?: SixDigitOrder): string {
  const folders = path.split('/');
  let file = folders.pop() ?? '';
  const parent = cleanSegment(folders.at(-1) ?? '');
  const [, first, second, extension = ''] = MONTH_DAY_FILE_RE.exec(file) ?? [];
  // A year folder at the top of a library names no title, and the reader reads the path another way.
  if (first && second && folders.length > 1 && YEAR_FOLDER_RE.test(parent)) {
    const [month, day] = [Number(first), Number(second)];
    if (isRealDay(Number(parent), month, day)) return [...folders, first, second + extension].join('/');
    if (isRealDay(Number(parent), day, month)) return [...folders, second, first + extension].join('/');
    return path;
  }
  const monthDay = folders.length > 1 && YEAR_FOLDER_RE.test(parent) ? MONTH_DAY_WORDS_FILE_RE.exec(file) : null;
  if (monthDay) {
    const [digits, a, b] = monthDay as unknown as [string, string, string];
    const rest = file.slice(digits.length);
    if (isRealDay(Number(parent), Number(a), Number(b))) return [...folders, `${parent}-${a}-${b}${rest}`].join('/');
    if (isRealDay(Number(parent), Number(b), Number(a))) return [...folders, `${parent}-${b}-${a}${rest}`].join('/');
  }
  const year = cleanSegment(folders.at(-2) ?? '');
  const dayOnly = folders.length > 2 && MONTH_FOLDER_RE.test(parent) && YEAR_FOLDER_RE.test(year) ? DAY_WORDS_FILE_RE.exec(file) : null;
  if (dayOnly && isRealDay(Number(year), Number(parent), Number(dayOnly[1]))) {
    return [...folders, `${year}-${parent}-${dayOnly[1]}${file.slice(dayOnly[0].length)}`].join('/');
  }
  file = file.replace(DAY_MONTH_YEAR_RUN_RE, (digits, a: string, b: string, y: string) => {
    const isYearFirst = isRealDay(Number(digits.slice(0, 4)), Number(digits.slice(4, 6)), Number(digits.slice(6)));
    const [one, two, fullYear] = [Number(a), Number(b), Number(y)];
    return !isYearFirst && (isRealDay(fullYear, two, one) || isRealDay(fullYear, one, two)) ? `${a}-${b}-${y}` : digits;
  });
  const run = sixDigitRunOf(file);
  const spelled = run ? spellSixDigits(run, yearFolderOf(folders), sixDigits) : null;
  if (run && spelled) file = file.slice(0, run.index) + spelled + file.slice(run.index! + run[0].length);
  return [...folders, file].join('/');
}

function readWith(path: string, naming: IssueNaming, kind: PeriodicalKind, sixDigits?: SixDigitOrder): IssueNameReading {
  const spelled = kind === 'newspaper' ? spellOutNewspaperDays(path, sixDigits) : path;
  const cut = spelled.lastIndexOf('/') + 1;
  return readIssuePath(spelled.slice(0, cut) + splitGluedMonths(spelled.slice(cut)), { naming });
}

/**
 * A name before any answer is given, the way a title's names are settled together. `sixDigits` is the
 * order already proven for the title's six-digit days, so such a name can add to what settles day and month.
 */
export function readUnsettledIssueName(relativePath: string, kind: PeriodicalKind = 'magazine', sixDigits?: SixDigitOrder): IssueNameReading {
  return readWith(relativePath.replace(/\\/g, '/'), {}, kind, sixDigits);
}

/** What a title's other names prove about the shared two-way shapes, as far as it counts for this kind of title. */
export function provenNamingFor(kind: PeriodicalKind, proven: IssueNaming): IssueNaming {
  if (kind === 'magazine') {
    const shapes: IssueNamingProof = { ...proven };
    delete shapes.sixDigits;
    delete shapes.editionKinds;
    return shapes;
  }
  return Object.fromEntries(NEWSPAPER_SHAPES_SETTLED_BY_NAMES.flatMap((shape) => (proven[shape] ? [[shape, proven[shape]]] : [])));
}

/** Whether a folder only sorts a magazine's issues, by year or as its specials, and names no magazine. */
export function isIssueGroupingFolder(name: string): boolean {
  const folder = cleanSegment(name);
  return YEAR_FOLDER_RE.test(folder) || GROUPING_FOLDER_RE.test(folder);
}

function readName(path: string, proven: IssueNamingProof = {}, kind: PeriodicalKind = 'magazine'): IssueNameReading {
  const reading = readWith(path, { ...NAMING[kind], ...provenNamingFor(kind, proven) }, kind, proven.sixDigits);
  // "2023-24" fits one reading only, issue 24 of 2023, yet the name reader leaves it open because it can also
  // be a span of two years. One file gives nothing else to go by, so that reading stands.
  const fitting = reading.twoWay?.applied === null ? Object.values(reading.twoWay.readings) : [];
  return fitting.length === 1 ? { ...reading, ...fitting[0]! } : reading;
}

/** The name reader gives a week as its Monday; here the issue stays a week when its name counts weeks. */
function weekOf({ date, precision, endDate }: IssueDate, stem: string): IssueDateReading | null {
  if (precision !== 'day' || endDate !== null) return null;
  const label = magazineIssueDateLabel(date, 'week');
  if (!label) return null;
  for (const [, week] of foldWord(stem).matchAll(WEEK_RE)) {
    if (label.startsWith(`Week ${Number(week)},`)) return { date, precision: 'week', label, endDate: null };
  }
  return null;
}

function quarterOf({ date: issueDate, label }: IssueNameReading): IssueDateReading | null {
  const quarter = QUARTER_LABEL_RE.exec(label ?? '');
  if (!quarter || issueDate?.precision !== 'month') return null;
  const dateLabel = magazineIssueDateLabel(issueDate.date, 'quarter');
  return dateLabel?.startsWith(`Q${quarter[1]} `) ? { date: issueDate.date, precision: 'quarter', label: dateLabel, endDate: null } : null;
}

/**
 * A season keeps its name and its own precision, dated the 1st of its first month. A winter that runs into the
 * next year ("Winter 2023-24", or "2023-12 Winter" as a rename writes it) starts in December of the first year.
 */
function seasonOf({ date: issueDate, label }: IssueNameReading, stem: string): IssueDateReading | null {
  if (issueDate?.precision !== 'month' || !label) return null;
  const names: string[] = [];
  for (const word of label.split(/[\s&/-]+/u)) {
    if (!ISSUE_SEASONS.has(foldWord(word))) break;
    names.push(word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
  }
  if (names.length === 0) return null;

  const filedUnder = ISSUE_SEASONS.get(foldWord(names[0]!))!;
  const name = names.join('-');
  const year = Number(issueDate.date.slice(0, 4));
  const month = Number(issueDate.date.slice(5, 7));
  const winterFrom = (first: number): IssueDateReading => ({
    date: `${first}-12-01`,
    precision: 'season',
    label: `${name} ${first}-${String((first + 1) % 100).padStart(2, '0')}`,
    endDate: null,
  });
  if (filedUnder === 1 && month === 12) return winterFrom(year);
  const yearPair = new RegExp(`(?<!\\d)${year - 1}\\s*[-/]\\s*(?:${year}|${String(year).slice(-2)})(?!\\d)`);
  if (filedUnder === 1 && month === 1 && yearPair.test(stem)) return winterFrom(year - 1);

  const start = SEASON_START_MONTHS[filedUnder]!;
  if (month !== filedUnder && month !== start) return null;
  return { date: `${year}-${String(start).padStart(2, '0')}-01`, precision: 'season', label: `${name} ${year}`, endDate: null };
}

/** The last month of "2026-11 November-December", the form a rename writes a double issue in. */
function renamedRangeEnd(date: string, stem: string): string | null {
  const [, year, month, months] = RENAMED_MONTHS_RE.exec(stem) ?? [];
  if (!year || !month || !months || `${year}-${month.padStart(2, '0')}-01` !== date) return null;
  // A range that ends in January is written with the year it ends in.
  for (const endYear of [Number(year), Number(year) + 1]) {
    const range = parseIssueDate(`${months} ${endYear}`);
    if (range?.date === date && range.precision === 'month' && range.endDate) return range.endDate;
  }
  return null;
}

/** A double issue: "November-December 2026" by its months, "8-14 November 2025" by its days. */
function doubleOf({ date, precision, endDate }: IssueDate, stem: string): IssueDateReading | null {
  if (precision !== 'month' && precision !== 'day') return null;
  const end = endDate ?? (precision === 'month' ? renamedRangeEnd(date, stem) : null);
  if (!end || !isMagazineIssueEnd(date, precision, end)) return null;
  const label = magazineIssueDateLabel(date, precision, end);
  return label ? { date, precision, label, endDate: end } : null;
}

function dateOf(reading: IssueNameReading, stem: string): IssueDateReading | null {
  const issueDate = reading.date;
  if (!issueDate) return null;
  const refined = weekOf(issueDate, stem) ?? quarterOf(reading) ?? seasonOf(reading, stem) ?? doubleOf(issueDate, stem);
  if (refined) return refined;
  const label = magazineIssueDateLabel(issueDate.date, issueDate.precision);
  return label ? { date: issueDate.date, precision: issueDate.precision, label, endDate: null } : null;
}

function numbersOf(reading: IssueNameReading, stem: string): IssueNumbers {
  const whole = (value: string | null) => (value !== null && MAGAZINE_ISSUE_NUMBER_PATTERN.test(value) ? value : null);
  const issueNumber = whole(reading.number);
  const issueVolume = whole(reading.volume);
  // The name reader files a volume printed alone ("Volume 22") as the number; here it stays the volume it is called.
  if (issueNumber !== null && issueVolume === null && reading.numberEnd === null) {
    const printsVolume = [...foldWord(stem).matchAll(VOLUME_RE)].some(([, value]) => Number(value) === Number(issueNumber));
    if (printsVolume) return { issueNumber: null, issueVolume: issueNumber, issueNumberEnd: null };
  }
  const numberEnd = whole(reading.numberEnd);
  // Stored the way an edit stores it, without leading zeros, so "07-08" and "7-8" are one issue.
  const issueNumberEnd = numberEnd !== null && isMagazineIssueNumberEnd(issueNumber, numberEnd) ? String(Number(numberEnd)) : null;
  return { issueNumber, issueVolume, issueNumberEnd };
}

function folderKind(folders: readonly string[]): MagazineIssueKind | null {
  for (const raw of [...folders].reverse()) {
    const folder = cleanSegment(raw);
    if (YEAR_FOLDER_RE.test(folder)) continue;
    const grouping = GROUPING_FOLDER_RE.exec(folder);
    if (!grouping) return null;
    if (grouping[1]) return 'special';
    if (grouping[2]) return 'annual';
    if (grouping[3]) return 'supplement';
  }
  return null;
}

/**
 * The kind of issue and the magazine's name, which depend on each other. Inside a folder that names the
 * magazine, kind words count only after that name, so an issue of "Annual Review" is a regular one. A name
 * the file itself leads with ends where its kind words begin: "Wired - Best of 2023" is a compilation of Wired.
 */
function nameAndKind(reading: IssueNameReading, stem: string, folders: readonly string[]): Pick<MagazineIssueParse, 'magazineName' | 'kind'> {
  const name = reading.seriesName;
  const lowerName = name?.toLowerCase() ?? null;
  const lead = lowerName !== null && stem.toLowerCase().startsWith(lowerName) ? lowerName.length : 0;
  const isFolderName = lowerName !== null && folders.some((folder) => cleanSegment(folder).toLowerCase().startsWith(lowerName));
  const from = isFolderName ? lead : 0;
  for (const [kind, re] of KIND_PATTERNS) {
    const match = re.exec(stem.slice(from));
    if (!match) continue;
    const at = from + match.index;
    return { magazineName: at < lead ? stem.slice(0, at).replace(/[\s\-:,;([]+$/u, '') || null : name, kind };
  }
  return { magazineName: name, kind: folderKind(folders) ?? (reading.special ? 'special' : 'regular') };
}

function issueLabel(date: IssueDateReading | null, numbers: IssueNumbers, edition: string | null = null): string | null {
  const numberLabel = magazineIssueNumberLabel(numbers.issueNumber, numbers.issueVolume, numbers.issueNumberEnd);
  const facts = [date?.label, numberLabel].filter(Boolean).join(' ');
  return [facts, edition].filter(Boolean).join(MAGAZINE_ISSUE_EDITION_SEPARATOR) || null;
}

function isSameIssue(a: IssueNameReading, b: IssueNameReading): boolean {
  const sameDate = a.date?.date === b.date?.date && a.date?.precision === b.date?.precision && a.date?.endDate === b.date?.endDate;
  return sameDate && a.number === b.number && a.numberEnd === b.numberEnd && a.volume === b.volume;
}

/** An edition as it is stored: plain words, no longer than its column, or null when nothing readable is left. */
function tidyEdition(words: string): string | null {
  let edition = words
    .replace(/[^\p{L}\p{N} &'.,+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(EDITION_EDGE_RE, '');
  if (edition.length > MAGAZINE_ISSUE_EDITION_MAX_LENGTH) {
    edition = edition
      .slice(0, MAGAZINE_ISSUE_EDITION_MAX_LENGTH + 1)
      .replace(/\s+\S*$/, '')
      .replace(EDITION_EDGE_RE, '');
  }
  return MAGAZINE_ISSUE_EDITION_PATTERN.test(edition) && edition.length <= MAGAZINE_ISSUE_EDITION_MAX_LENGTH ? edition : null;
}

/**
 * A newspaper file's edition or supplement: the words after its date ("Sport", "Evening Edition"). Words
 * are dropped off the end of the name for as long as it still reads as the same issue, so the reader that
 * found the date also says where it ends. The paper's own name is not an edition: "2025-11-08 The Daily
 * Courier" has none.
 */
function editionOf(folders: readonly string[], stem: string, reading: IssueNameReading, proven: IssueNamingProof): string | null {
  if (!reading.date) return null;
  const words = stem.split(' ');
  const folderPath = folders.length > 0 ? `${folders.join('/')}/` : '';
  const read = (count: number) => readName(`${folderPath}${words.slice(0, count).join(' ')}.pdf`, proven, 'newspaper');
  if (!isSameIssue(read(words.length), reading)) return null;

  let kept = words.length;
  const fewest = Math.max(1, words.length - EDITION_MAX_WORDS);
  while (kept > fewest && isSameIssue(read(kept - 1), reading)) kept -= 1;
  if (kept === fewest && fewest > 1 && isSameIssue(read(kept - 1), reading)) return null;
  // A first word without a digit holds no date: the date sits in the folders, and the whole name is the paper's and the edition's.
  const tail = kept === 1 && !/\d/.test(words[0]!) ? words : words.slice(kept);

  const ownName = new Set((reading.seriesName ?? '').split(/[^\p{L}\p{N}]+/u).map(foldWord));
  while (tail.length > 0 && (ownName.has(foldWord(tail[0]!.replace(/[^\p{L}\p{N}]+/gu, ''))) || !/[\p{L}\p{N}]/u.test(tail[0]!))) tail.shift();
  return tidyEdition(tail.join(' '));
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
    const date = dateOf(readName(text.replace(/\//g, ' ')), text);
    if (!date || date.precision === 'year' || (pathYear !== null && date.date.slice(0, 4) !== pathYear)) continue;
    const dated: MagazineIssueParse = {
      ...issue,
      issueDate: date.date,
      precision: date.precision,
      issueEndDate: date.endDate,
      label: issueLabel(date, { issueNumber: issue.issueNumber, issueVolume: issue.issueVolume, issueNumberEnd: issue.issueNumberEnd ?? null }),
    };
    const undated = { ...issue, issueDate: null, precision: null };
    dated.sortKey =
      issue.issueNumber !== null ? issue.sortKey : issue.issueVolume !== null ? magazineIssueSortKey(undated) : magazineIssueSortKey(dated);
    return dated;
  }
  return null;
}

/** The kind a title learned for an edition. The key comes from a file name, so only one the title holds itself counts: every object answers to "constructor". */
function learnedKindOf(kinds: IssueNamingProof['editionKinds'], key: string): MagazineIssueKind | undefined {
  return kinds && Object.hasOwn(kinds, key) ? kinds[key] : undefined;
}

/**
 * Reads a magazine issue from its path relative to the library folder. The shared name reader finds the
 * magazine, the date and the numbers; this adds what an issue keeps here on top: a week, season or quarter
 * as its own precision, the kind of issue, and a volume printed alone. `proven` holds what the magazine's
 * other names prove about a name that reads two ways. `periodical` is the library's kind: a newspaper's names
 * read as dates wherever they can, and the words after the date are the file's edition or supplement.
 * Synchronous, and safe to run per file in a scan.
 */
export function parseMagazinePath(relativePath: string, proven: IssueNamingProof = {}, periodical: PeriodicalKind = 'magazine'): MagazineIssueParse {
  const path = relativePath.replace(/\\/g, '/');
  const folders = path.split('/').filter(Boolean);
  const stem = cleanSegment((folders.pop() ?? '').replace(BOOK_EXTENSION_RE, '').replace(DOWNLOAD_COPY_RE, ''));

  const reading = readName(path, proven, periodical);
  const date = dateOf(reading, stem);
  const numbers = numbersOf(reading, stem);
  // A file that names no issue at all still joins the magazine its own name gives.
  const saysNothing = date === null && numbers.issueNumber === null && numbers.issueVolume === null;
  const { magazineName, kind } = nameAndKind(reading, stem, folders);
  const edition = periodical === 'newspaper' ? editionOf(folders, stem, reading, proven) : null;
  // What someone set by hand for a file of this edition counts for more than what its words, or the library's, suggest.
  const learnedKind = edition ? learnedKindOf(proven.editionKinds, magazineIssueEditionKey(edition)) : undefined;
  const parse: MagazineIssueParse = {
    magazineName: magazineName ?? (saysNothing ? stem || null : null),
    issueDate: date?.date ?? null,
    precision: date?.precision ?? null,
    issueNumber: numbers.issueNumber,
    issueVolume: numbers.issueVolume,
    kind: learnedKind ?? (kind === 'regular' && isNewspaperSupplementName(edition, proven.sectionKeys) ? 'supplement' : kind),
    label: issueLabel(date, numbers, edition),
    issueEndDate: date?.endDate ?? null,
    issueNumberEnd: numbers.issueNumberEnd,
    ...(edition ? { issueEdition: edition } : {}),
    sortKey: null,
  };
  parse.sortKey = magazineIssueSortKey(parse);
  return parse;
}
