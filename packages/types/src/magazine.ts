import type { BookCard } from "./book";
import type { BulkRunStatus } from "./bulk-runs";
import { foldWord } from "./issue-name-words";

export const LIBRARY_CONTENT_TYPES = ["books", "magazines", "newspapers"] as const;
export type LibraryContentType = (typeof LIBRARY_CONTENT_TYPES)[number];

/** Libraries whose every file is a dated issue of a title. What the two kinds share hangs off this list. */
export const PERIODICAL_LIBRARY_CONTENT_TYPES = ["magazines", "newspapers"] as const satisfies readonly LibraryContentType[];
export type PeriodicalLibraryContentType = (typeof PERIODICAL_LIBRARY_CONTENT_TYPES)[number];

export const PERIODICAL_KINDS = ["magazine", "newspaper"] as const;
export type PeriodicalKind = (typeof PERIODICAL_KINDS)[number];

const PERIODICAL_KIND_BY_CONTENT_TYPE: Readonly<Record<PeriodicalLibraryContentType, PeriodicalKind>> = {
  magazines: "magazine",
  newspapers: "newspaper",
};

/** Whether a library's files are issues: a magazine library or a newspaper library. */
export function isPeriodicalLibrary(contentType: LibraryContentType | null | undefined): contentType is PeriodicalLibraryContentType {
  return contentType != null && (PERIODICAL_LIBRARY_CONTENT_TYPES as readonly string[]).includes(contentType);
}

/** The kind of title a library holds, for where a newspaper differs from a magazine. Null for a book library. */
export function periodicalKindOf(contentType: LibraryContentType | null | undefined): PeriodicalKind | null {
  return isPeriodicalLibrary(contentType) ? PERIODICAL_KIND_BY_CONTENT_TYPE[contentType] : null;
}

export const MAGAZINE_ISSUE_KINDS = ["regular", "special", "annual", "compilation", "supplement"] as const;
export type MagazineIssueKind = (typeof MAGAZINE_ISSUE_KINDS)[number];

/** How much of `issueDate` is meaningful: a month issue is stored as the 1st of that month. */
export const MAGAZINE_ISSUE_DATE_PRECISIONS = ["year", "season", "quarter", "month", "week", "day"] as const;
export type MagazineIssueDatePrecision = (typeof MAGAZINE_ISSUE_DATE_PRECISIONS)[number];

/** `embedded`: some facts came from inside the file, such as a date named by an archive's page folder. */
export const MAGAZINE_METADATA_SOURCES = ["path", "embedded", "manual"] as const;
export type MagazineMetadataSource = (typeof MAGAZINE_METADATA_SOURCES)[number];

/** A magazine issue as stored for a book and sent to the client. */
export interface MagazineIssue {
  issueDate: string | null;
  precision: MagazineIssueDatePrecision | null;
  issueNumber: string | null;
  issueVolume: string | null;
  kind: MagazineIssueKind;
  label: string | null;
  source: MagazineMetadataSource;
  /**
   * Where a double issue ends: its last day at day precision, or the first day of its last month at
   * month precision ("November-December" ends on 1 December). Absent or null for a single issue.
   */
  issueEndDate?: string | null;
  /** The second number of a double issue: 8 for "7-8". Absent or null for a single issue. */
  issueNumberEnd?: string | null;
  /**
   * Which of a day's files this is: a newspaper's edition ("Evening", "Scotland") or the section or
   * supplement it holds ("Sport"). Absent or null for the paper itself, and for every magazine issue.
   */
  issueEdition?: string | null;
}

const ISSUE_KIND_FILE_WORDS: Record<MagazineIssueKind, string | null> = {
  regular: null,
  special: "Special",
  annual: "Annual",
  compilation: "Best of",
  supplement: "Supplement",
};

function isoWeekOf(isoDate: string): { year: number; week: number } {
  const date = new Date(`${isoDate}T00:00:00Z`);
  const thursday = new Date(date.getTime() + (3 - ((date.getUTCDay() + 6) % 7)) * 86_400_000);
  const year = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const weekOneThursday = jan4.getTime() + (3 - ((jan4.getUTCDay() + 6) % 7)) * 86_400_000;
  return { year, week: Math.round((thursday.getTime() - weekOneThursday) / (7 * 86_400_000)) + 1 };
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** A season issue is dated the 1st of its first month; a winter that runs into the next year starts in December. */
const SEASON_BY_START_MONTH: Readonly<Record<number, string>> = { 1: "Winter", 3: "Spring", 6: "Summer", 9: "Autumn", 12: "Winter" };
const SEASON_WORD = /^(?:spring|summer|autumn|fall|winter)$/i;
const QUARTER_START_MONTHS: readonly number[] = [1, 4, 7, 10];

export const MAGAZINE_ISSUE_LABEL_MAX_LENGTH = 100;
export const MAGAZINE_ISSUE_EDITION_MAX_LENGTH = 60;
/** An edition is written into file names, so it holds letters and digits with plain punctuation, and at least one letter. */
export const MAGAZINE_ISSUE_EDITION_PATTERN = /^(?=.*\p{L})[\p{L}\p{N}][\p{L}\p{N} &'.,+-]*$/u;
/** What sits between an issue's date and numbers and its edition in a label: "8 November 2025 · Sport". */
export const MAGAZINE_ISSUE_EDITION_SEPARATOR = " · ";

/**
 * Words that make a newspaper file a section or pull-out of the day's paper and not an edition of it.
 * "Sport" and "Weekend Magazine" are supplements; "Evening" and "Scotland" are editions. In English,
 * French, German, Spanish, Italian and Dutch, each spelled as `foldWord` leaves it. Sections the list
 * misses are named in the library's own words (`Library.newspaperSectionWords`), and a title the words
 * read wrongly is taught by setting one file's kind by hand.
 */
const NEWSPAPER_SUPPLEMENT_WORDS: ReadonlySet<string> = new Set([
  "sport",
  "sports",
  "business",
  "money",
  "finance",
  "review",
  "travel",
  "culture",
  "arts",
  "magazine",
  "puzzles",
  "property",
  "motoring",
  "supplement",
  "section",
  "pullout",
  // French
  "economie",
  "finances",
  "affaires",
  "voyages",
  "loisirs",
  "immobilier",
  "cahier",
  // German
  "wirtschaft",
  "finanzen",
  "kultur",
  "feuilleton",
  "reise",
  "reisen",
  "immobilien",
  "beilage",
  "magazin",
  "ratsel",
  "raetsel",
  // Spanish
  "deportes",
  "economia",
  "negocios",
  "finanzas",
  "cultura",
  "viajes",
  "suplemento",
  "revista",
  "pasatiempos",
  // Italian
  "finanza",
  "viaggi",
  "motori",
  "spettacoli",
  "supplemento",
  "inserto",
  // Dutch
  "financien",
  "cultuur",
  "wonen",
  "bijlage",
  "katern",
  "puzzels",
]);

/** Whether a file named by this edition already reads back as its kind, so the kind's word is not added: "Sport", "Christmas Special". */
function editionSaysKind(edition: string | null, kind: MagazineIssueKind, kindWord: string, sectionKeys: readonly string[]): boolean {
  if (!edition) return false;
  return (kind === "supplement" && isNewspaperSupplementName(edition, sectionKeys)) || edition.toLowerCase().includes(kindWord.toLowerCase());
}

/**
 * Whether an edition's words name a section or supplement, which makes its file a supplement. `sectionKeys`
 * are a library's own words for its sections, as `newspaperSectionKeys` gives them.
 */
export function isNewspaperSupplementName(edition: string | null | undefined, sectionKeys: readonly string[] = []): boolean {
  if (!edition) return false;
  if (
    foldWord(edition)
      .split(/[^\p{L}]+/u)
      .some((word) => NEWSPAPER_SUPPLEMENT_WORDS.has(word))
  ) {
    return true;
  }
  const named = ` ${magazineIssueEditionKey(edition)} `;
  return sectionKeys.some((key) => named.includes(` ${key} `));
}

/** The most words of its own a newspaper library can have for its sections. */
export const NEWSPAPER_SECTION_WORDS_MAX = 100;

/** A library's words for its sections, each once however it is spelled, without those that hold no letter or digit. */
export function normalizeNewspaperSectionWords(words: readonly string[]): string[] {
  const byKey = new Map<string, string>();
  for (const word of words) {
    const key = magazineIssueEditionKey(word);
    if (key && !byKey.has(key)) byKey.set(key, word.trim().replace(/\s+/g, " "));
  }
  return [...byKey.values()];
}

/** The form a library's section words are compared in, see `isNewspaperSupplementName`. */
export function newspaperSectionKeys(words: readonly string[]): string[] {
  return normalizeNewspaperSectionWords(words).map(magazineIssueEditionKey);
}

/** The form an edition is compared in, so "Économie" and "economie" name one section of a title. */
export function magazineIssueEditionKey(edition: string): string {
  return foldWord(edition)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
/** Issue and volume numbers are whole numbers, so they can order issues that carry no date. */
export const MAGAZINE_ISSUE_NUMBER_PATTERN = /^\d{1,9}$/;

/** An issue as a person enters it. A null label takes the one the issue's facts give. */
export interface MagazineIssueInput {
  issueDate: string | null;
  precision: MagazineIssueDatePrecision | null;
  issueNumber: string | null;
  issueVolume: string | null;
  kind: MagazineIssueKind;
  label: string | null;
  issueEndDate?: string | null;
  issueNumberEnd?: string | null;
  issueEdition?: string | null;
}

/**
 * Whether `issueDate` is a real date that starts a period of this precision, the way issues are
 * stored: a month on the 1st, a season on the 1st of its first month, a quarter on the 1st of
 * January, April, July or October, a week on its Monday and a year on 1 January.
 */
export function isMagazineIssuePeriodStart(issueDate: string, precision: MagazineIssueDatePrecision): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(issueDate);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  if (year < 1800 || year > 2199) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false;
  switch (precision) {
    case "day":
      return true;
    case "week":
      return date.getUTCDay() === 1;
    case "month":
      return day === 1;
    case "season":
      return day === 1 && month in SEASON_BY_START_MONTH;
    case "quarter":
      return day === 1 && QUARTER_START_MONTHS.includes(month);
    case "year":
      return day === 1 && month === 1;
  }
}

/**
 * Whether `endDate` ends a double issue that starts on `issueDate`: a later day for an issue dated to
 * the day, the first day of a later month for one dated to the month. No other precision has an end.
 */
export function isMagazineIssueEnd(issueDate: string, precision: MagazineIssueDatePrecision, endDate: string): boolean {
  if (precision !== "day" && precision !== "month") return false;
  return isMagazineIssuePeriodStart(issueDate, precision) && isMagazineIssuePeriodStart(endDate, precision) && endDate > issueDate;
}

/** Whether `numberEnd` is the second number of a double issue numbered `issueNumber`: a whole number after it. */
export function isMagazineIssueNumberEnd(issueNumber: string | null, numberEnd: string): boolean {
  if (!issueNumber || !MAGAZINE_ISSUE_NUMBER_PATTERN.test(issueNumber) || !MAGAZINE_ISSUE_NUMBER_PATTERN.test(numberEnd)) return false;
  return Number(numberEnd) > Number(issueNumber);
}

/** "Vol. 5 No. 3", "#142", "#7-8" or "Vol. 5": how an issue's numbers read after its date. */
export function magazineIssueNumberLabel(
  issueNumber: string | null,
  issueVolume: string | null,
  issueNumberEnd: string | null = null,
): string | null {
  const number = issueNumber && issueNumberEnd ? `${issueNumber}-${issueNumberEnd}` : issueNumber;
  if (issueVolume && number) return `Vol. ${issueVolume} No. ${number}`;
  if (number) return `#${number}`;
  if (issueVolume) return `Vol. ${issueVolume}`;
  return null;
}

/** "November-December 2026", "December-January 2024-25", "8-14 November 2025" or "29 November-5 December 2025". */
function doubleIssueDateLabel(issueDate: string, precision: "day" | "month", endDate: string): string {
  const [year, month, day] = issueDate.split("-").map(Number);
  const [endYear, endMonth, endDay] = endDate.split("-").map(Number);
  const from = MONTH_NAMES[month - 1];
  const to = MONTH_NAMES[endMonth - 1];
  if (precision === "month") return `${from}-${to} ${year}${endYear === year ? "" : `-${String(endYear % 100).padStart(2, "0")}`}`;
  if (endYear !== year) return `${day} ${from} ${year}-${endDay} ${to} ${endYear}`;
  return endMonth === month ? `${day}-${endDay} ${from} ${year}` : `${day} ${from}-${endDay} ${to} ${year}`;
}

/**
 * "15 March 2024", "Week 12, 2024", "March 2024", "Spring 2024", "Winter 2023-24", "Q2 2024" or "2024".
 * With the end of a double issue: "November-December 2026" or "8-14 November 2025".
 */
export function magazineIssueDateLabel(
  issueDate: string | null,
  precision: MagazineIssueDatePrecision | null,
  issueEndDate: string | null = null,
): string | null {
  if (!issueDate || !precision || !isMagazineIssuePeriodStart(issueDate, precision)) return null;
  if (issueEndDate && (precision === "day" || precision === "month") && isMagazineIssueEnd(issueDate, precision, issueEndDate)) {
    return doubleIssueDateLabel(issueDate, precision, issueEndDate);
  }
  const [year, month, day] = issueDate.split("-").map(Number);
  switch (precision) {
    case "day":
      return `${day} ${MONTH_NAMES[month - 1]} ${year}`;
    case "week": {
      const { year: weekYear, week } = isoWeekOf(issueDate);
      return `Week ${week}, ${weekYear}`;
    }
    case "month":
      return `${MONTH_NAMES[month - 1]} ${year}`;
    case "season":
      return month === 12 ? `Winter ${year}-${String((year + 1) % 100).padStart(2, "0")}` : `${SEASON_BY_START_MONTH[month]} ${year}`;
    case "quarter":
      return `Q${(month - 1) / 3 + 1} ${year}`;
    case "year":
      return String(year);
  }
}

/**
 * Series indexes sort as [whole, fraction] with both parts compared as numbers, so the fraction is
 * always four digits: `2024.0300` (March) sorts before `2024.0318` (a week) and `2024.1100`.
 */
export function magazineIssueSortKey(issue: Pick<MagazineIssue, "issueDate" | "precision" | "issueNumber" | "issueVolume">): string | null {
  if (issue.issueDate && issue.precision) {
    const [year, month, day] = issue.issueDate.split("-");
    if (issue.precision === "year") {
      const number = Number(issue.issueNumber);
      const position = Number.isInteger(number) && number >= 1 && number <= 9999 ? String(number).padStart(4, "0") : "0000";
      return `${year}.${position}`;
    }
    return `${year}.${month}${issue.precision === "day" || issue.precision === "week" ? day : "00"}`;
  }
  const number = issue.issueNumber && /^\d+$/.test(issue.issueNumber) ? issue.issueNumber : null;
  const volume = issue.issueVolume && /^\d+$/.test(issue.issueVolume) ? issue.issueVolume : null;
  if (number && volume && number.length <= 4) return `${volume}.${number.padStart(4, "0")}`;
  return number ?? volume;
}

type IssueNumbers = Pick<MagazineIssue, "issueNumber" | "issueVolume">;

/** The key an issue's numbers alone give: what orders a run by number rather than by date. */
export function magazineIssueNumberSortKey(issue: IssueNumbers): string | null {
  return magazineIssueSortKey({ issueDate: null, precision: null, issueNumber: issue.issueNumber, issueVolume: issue.issueVolume });
}

/**
 * Whether an issue's run orders it by its numbers: its series index is the key its numbers give.
 * A scan orders a numbered issue that way when its date was found only inside the file, so a run
 * where some files carry no date still sorts as one run.
 */
export function isMagazineIssueOrderedByNumber(seriesIndex: string | null | undefined, issue: IssueNumbers): boolean {
  const key = magazineIssueNumberSortKey(issue);
  return key !== null && key === (seriesIndex ?? null);
}

/**
 * The label an issue's facts give, the way a scan writes it: its date, then its numbers ("June 2024 #142"),
 * then the edition of a newspaper file ("8 November 2025 · Sport").
 */
export function magazineIssueLabel(
  issue: Pick<MagazineIssue, "issueDate" | "precision" | "issueNumber" | "issueVolume" | "issueEndDate" | "issueNumberEnd" | "issueEdition">,
): string | null {
  const parts = [
    magazineIssueDateLabel(issue.issueDate, issue.precision, issue.issueEndDate ?? null),
    magazineIssueNumberLabel(issue.issueNumber, issue.issueVolume, issue.issueNumberEnd ?? null),
  ];
  const facts = parts.filter(Boolean).join(" ");
  return [facts, issue.issueEdition].filter(Boolean).join(MAGAZINE_ISSUE_EDITION_SEPARATOR) || null;
}

type IssueOrderFacts = Pick<MagazineIssue, "issueNumber" | "issueVolume"> & Partial<Pick<MagazineIssue, "source">>;

/** Whether a file name may carry the issue's date: not when its run orders it by number (see `formatMagazineIssueKey`). */
function dateOrdersIssue(issue: IssueOrderFacts, options: { orderedByNumber?: boolean }): boolean {
  const orderedByNumber = options.orderedByNumber ?? issue.source === "embedded";
  return !orderedByNumber || (!issue.issueNumber && !issue.issueVolume);
}

/**
 * The month folder an issue is filed under, `11`, for an issue dated to a day or a month; null for any
 * other. A daily fills a year folder with 300 files, so a newspaper library files by month below the year.
 * Left out, like the date in `formatMagazineIssueKey`, when the issue's run orders it by number.
 */
export function formatMagazineIssueMonth(
  issue: Pick<MagazineIssue, "issueDate" | "precision"> & IssueOrderFacts,
  options: { orderedByNumber?: boolean } = {},
): string | null {
  if (!issue.issueDate || (issue.precision !== "day" && issue.precision !== "month") || !dateOrdersIssue(issue, options)) return null;
  return issue.issueDate.slice(5, 7);
}

/**
 * The issue as a file name part: sorts by date in a file browser and reads back to the same issue,
 * so renaming never changes what a later scan finds (`2024-03`, `2026-11 November-December`,
 * `2025-11-08 to 2025-11-14`, `2023-12 Winter`, `2024 Q2`, `2024-W12`, `2024 #25`, `2024 #7-8`,
 * `2024 Special`, and `2025-11-08 Sport` for a newspaper's edition). The date stays out when its run
 * orders the issue by number (`orderedByNumber`, else when the date was found inside the file): a date
 * in the name would take over the order on the next scan. `sectionKeys` are the own section words of the
 * library the file is named for, as `newspaperSectionKeys` gives them: its names read back by them too.
 */
export function formatMagazineIssueKey(
  issue: Pick<
    MagazineIssue,
    "issueDate" | "precision" | "issueNumber" | "issueVolume" | "kind" | "label" | "issueEndDate" | "issueNumberEnd" | "issueEdition"
  > &
    Partial<Pick<MagazineIssue, "source">>,
  options: { orderedByNumber?: boolean; sectionKeys?: readonly string[] } = {},
): string | null {
  const parts: string[] = [];
  if (issue.issueDate && issue.precision && dateOrdersIssue(issue, options)) {
    const [year, month] = issue.issueDate.split("-");
    const end = issue.issueEndDate && isMagazineIssueEnd(issue.issueDate, issue.precision, issue.issueEndDate) ? issue.issueEndDate : null;
    // An issue stored before the end of a double issue was kept has its range in its label only.
    const qualifier = (end ? magazineIssueDateLabel(issue.issueDate, issue.precision, end) : issue.label)?.split(" ")[0] ?? "";
    switch (issue.precision) {
      case "day":
        parts.push(end ? `${issue.issueDate} to ${end}` : issue.issueDate);
        break;
      case "week": {
        const { year: weekYear, week } = isoWeekOf(issue.issueDate);
        parts.push(`${weekYear}-W${String(week).padStart(2, "0")}`);
        break;
      }
      case "month":
        parts.push(/^[A-Za-z]+-[A-Za-z]+$/.test(qualifier) ? `${year}-${month} ${qualifier}` : `${year}-${month}`);
        break;
      case "season":
        // A label someone wrote need not start with the season, and the file name must still read back.
        parts.push(`${year}-${month} ${SEASON_WORD.test(qualifier) ? qualifier : (SEASON_BY_START_MONTH[Number(month)] ?? "")}`.trimEnd());
        break;
      case "quarter":
        parts.push(`${year} Q${Math.floor((Number(month) - 1) / 3) + 1}`);
        break;
      case "year":
        parts.push(year);
        break;
    }
  }
  const numbers = magazineIssueNumberLabel(issue.issueNumber, issue.issueVolume, issue.issueNumberEnd ?? null);
  if (numbers) parts.push(numbers);
  const edition = issue.issueEdition || null;
  if (edition) parts.push(edition);
  const kindWord = ISSUE_KIND_FILE_WORDS[issue.kind];
  if (kindWord && !editionSaysKind(edition, issue.kind, kindWord, options.sectionKeys ?? [])) parts.push(kindWord);
  return parts.length > 0 ? parts.join(" ") : null;
}

/** The text a model copied off an issue's cover, each null when the cover does not print it. */
export interface MagazineIssueCoverText {
  date: string | null;
  number: string | null;
  volume: string | null;
  /** Words that mark the issue's kind, such as "Special Edition" or "Annual". */
  kind: string | null;
}

/**
 * `POST /books/:id/magazine-issue/cover-reading`: what the cover prints, and the issue the issue
 * parser reads from that text. `issue` is null when the text gives neither a date nor a number. Nothing
 * is saved: the editor fills its form with it for a person to check.
 */
export interface MagazineIssueCoverReading {
  printed: MagazineIssueCoverText;
  issue: MagazineIssueInput | null;
}

/** `GET /magazine-issues/cover-reading`: whether the admin turned the feature on and gave it a Vision model. */
export interface MagazineIssueCoverReadingStatus {
  enabled: boolean;
}

/** `errorCode` values of a cover reading that failed, so the editor can say why in its own words. */
export const MAGAZINE_COVER_READING_ERROR_CODES = [
  "COVER_READING_OFF",
  "COVER_READING_BUDGET",
  "COVER_READING_NO_COVER",
  "COVER_READING_REFUSED",
  "COVER_READING_TIMEOUT",
  "COVER_READING_PROVIDER",
] as const;
export type MagazineCoverReadingErrorCode = (typeof MAGAZINE_COVER_READING_ERROR_CODES)[number];

/** Most undated issues one run reads; the rest wait for the next run. */
export const MAGAZINE_COVER_RUN_MAX = 500;
/** Most readings the review list sends at once; the next ones come as these are settled. */
export const MAGAZINE_ISSUE_SUGGESTION_PAGE = 100;

/**
 * A run reading the covers of a magazine's undated issues in the background. `suggested` counts
 * covers that gave a date or number and `nothing` those that gave neither; both wait for review.
 */
export interface MagazineCoverRun {
  id: string;
  status: BulkRunStatus;
  total: number;
  processed: number;
  suggested: number;
  nothing: number;
  skipped: number;
  failed: number;
  /** Why a run stopped early, such as `budget-reached`. */
  errorCode: string | null;
  /** Whether the viewer started it, and so may stop it from the magazine's page. */
  mine: boolean;
}

/** `POST /magazine-issues/cover-runs`: read the covers of a magazine's undated issues. */
export interface StartMagazineCoverRun {
  seriesId: number;
  libraryId?: number;
}

/** A cover reading waiting on its magazine's page for a person to accept or dismiss it. */
export interface MagazineIssueSuggestion {
  /** The issue as it stands, with its cover, so the reading can be checked against both. */
  book: BookCard;
  reading: MagazineIssueCoverReading;
  readAt: string;
}

/** `GET /magazine-issues/suggestions?seriesId=`: the readings waiting for review, in the magazine's order. */
export interface MagazineIssueSuggestionsResponse {
  /** The first readings; `pending` counts them all. */
  suggestions: MagazineIssueSuggestion[];
  pending: number;
  /** Of `pending`, the readings whose cover gave no date or number. */
  blank: number;
  /** Undated issues whose covers have not been read: what a new run would read, up to its limit. */
  unread: number;
  run: MagazineCoverRun | null;
}

/** Where the year sits in a newspaper's six-digit day: "251108" as 8 November 2025, or "081125" with it last. */
export const SIX_DIGIT_DAY_ORDERS = ["year-first", "year-last"] as const;
export type SixDigitDayOrder = (typeof SIX_DIGIT_DAY_ORDERS)[number];

/** A newspaper file whose six-digit name reads as two days, with the day each order gives, `YYYY-MM-DD`. */
export interface OpenIssueDay {
  bookId: number;
  fileName: string;
  days: Record<SixDigitDayOrder, string>;
}

/** `GET /magazine-issues/open-days?seriesId=`: a newspaper's undated files whose six-digit names read as two days. */
export interface OpenIssueDaysResponse {
  count: number;
  /** One of them to choose a reading for. The title's other names follow the choice. */
  example: OpenIssueDay | null;
  /** The title's files are still being read again after an edit, so those counted may yet be dated. */
  continuing: boolean;
}

/** `POST /books/:id/magazine-issue/day-order`: date the file by this order, which its title's other names then follow. */
export interface PickIssueDayOrder {
  order: SixDigitDayOrder;
}

export interface PickIssueDayOrderResponse {
  /** The title's other files read again so far. */
  reread: number;
  /** The rest are still being read again, in the background. */
  continuing: boolean;
}

/** `POST /magazine-issues/suggestions/dismiss`: drop readings without changing their issues. */
export interface DismissMagazineIssueSuggestions {
  bookIds: number[];
}

export interface MagazineIssueParse {
  magazineName: string | null;
  /** `YYYY-MM-DD`, the first day of the period the issue covers. */
  issueDate: string | null;
  precision: MagazineIssueDatePrecision | null;
  issueNumber: string | null;
  issueVolume: string | null;
  kind: MagazineIssueKind;
  /** What the UI shows, such as "March 2024", "November-December 2026" or "June 2024 #142". */
  label: string | null;
  issueEndDate?: string | null;
  issueNumberEnd?: string | null;
  /** A newspaper file's edition or supplement, from the words after its date. */
  issueEdition?: string | null;
  /**
   * The value stored as the series index so every existing series ordering sorts issues by date:
   * `YYYY.MMDD` for dated issues, the issue number when there is no date.
   */
  sortKey: string | null;
}

/** A stretch of a magazine's listing whose issues share a year. */
export interface IssueYearRun {
  /** Null for issues that name no date. */
  year: number | null;
  /** Position of the run's first issue in the listing. */
  start: number;
  count: number;
}

/**
 * Splits issue years, in listing order, into runs that share a year, so either sort direction keeps
 * its order. An undated issue between two issues of one year belongs to that year; anywhere else
 * it stays undated rather than be filed under a guess.
 */
export function issueYearRuns(years: readonly (number | null)[]): IssueYearRun[] {
  const nextDated: (number | null)[] = [];
  for (let index = years.length - 1, next: number | null = null; index >= 0; index--) {
    nextDated[index] = next;
    next = years[index] ?? next;
  }

  const runs: IssueYearRun[] = [];
  let previousDated: number | null = null;
  years.forEach((ownYear, index) => {
    const year = ownYear ?? (previousDated !== null && previousDated === nextDated[index] ? previousDated : null);
    previousDated = ownYear ?? previousDated;
    const current = runs.at(-1);
    if (current && current.year === year) current.count += 1;
    else runs.push({ year, start: index, count: 1 });
  });
  return runs;
}

/** How many issues of a title are dated in one month. */
export interface IssueMonthCount {
  year: number;
  /** 1 to 12. */
  month: number;
  count: number;
}

/** A title's issues counted by month over its whole run, oldest month first, with those that name no date. */
export interface IssueMonths {
  months: IssueMonthCount[];
  undated: number;
}

/** The stretch of a title's run that one page of a newspaper lists: a month as `2025-11`, or its undated issues. */
export type IssuePeriod = string;
export const ISSUE_PERIOD_UNDATED = "undated";
export const ISSUE_PERIOD_PATTERN = /^(?:(?:18|19|20|21)\d{2}-(?:0[1-9]|1[0-2])|undated)$/;

/**
 * A newspaper title with more issues than this lists one month at a time. A shorter one, such as a
 * handful of kept front pages spread over decades, lists whole under year headings like a magazine.
 */
export const NEWSPAPER_MONTH_PAGING_MIN_ISSUES = 120;

export function issuePeriodOf(year: number, month: number): IssuePeriod {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** The year and month a period names; null for the undated period and for anything that is no period. */
export function issuePeriodMonth(period: IssuePeriod | null | undefined): { year: number; month: number } | null {
  if (!period || period === ISSUE_PERIOD_UNDATED || !ISSUE_PERIOD_PATTERN.test(period)) return null;
  return { year: Number(period.slice(0, 4)), month: Number(period.slice(5, 7)) };
}

/** The periods that hold issues, oldest first, the undated ones last. */
export function issuePeriods(issueMonths: IssueMonths): IssuePeriod[] {
  const periods = issueMonths.months.filter(({ count }) => count > 0).map(({ year, month }) => issuePeriodOf(year, month));
  return issueMonths.undated > 0 ? [...periods, ISSUE_PERIOD_UNDATED] : periods;
}

/** The period a title's page opens on: its latest month, or its first when it lists oldest first. Null for no issues. */
export function openingIssuePeriod(issueMonths: IssueMonths, order: "asc" | "desc"): IssuePeriod | null {
  const dated = issueMonths.months.filter(({ count }) => count > 0);
  const month = order === "asc" ? dated[0] : dated.at(-1);
  if (month) return issuePeriodOf(month.year, month.month);
  return issueMonths.undated > 0 ? ISSUE_PERIOD_UNDATED : null;
}

/**
 * How many months an issue dated to the month covers: 2 for September-October 1988, else 1. From the
 * end of a double issue when it is stored, else from a label that names two months.
 */
export function magazineIssueMonthSpan(issue: Pick<MagazineIssue, "issueDate" | "precision" | "label" | "issueEndDate">): number {
  const { issueDate, issueEndDate, label } = issue;
  if (issueDate && issueEndDate && issue.precision === "month" && isMagazineIssueEnd(issueDate, "month", issueEndDate)) {
    const [year, month] = issueDate.split("-").map(Number);
    const [endYear, endMonth] = issueEndDate.split("-").map(Number);
    return (endYear - year) * 12 + endMonth - month + 1;
  }
  const range = label?.match(/^([A-Z][a-z]+)-([A-Z][a-z]+) \d{4}\b/);
  const names: readonly string[] = MONTH_NAMES;
  const from = range ? names.indexOf(range[1]!) : -1;
  const to = range ? names.indexOf(range[2]!) : -1;
  return from === -1 || to === -1 || from === to ? 1 : ((to - from + 12) % 12) + 1;
}

/** The most stretches of possible gaps one magazine reports; `count` still covers them all. */
export const MAGAZINE_ISSUE_GAP_LIMIT = 100;

/** A stretch of issues a magazine may be missing, between two issues the library has. */
export interface MagazineIssueGap {
  /** The year a dated stretch falls in (a stretch never crosses one); null on a run counted by number. */
  year: number | null;
  /** How many issues the stretch may hold. */
  count: number;
  /** Its first and last issue, labelled the way issues are ("April 1997", "Vol. 100"); the same for one issue. */
  firstLabel: string;
  lastLabel: string;
}

/**
 * Issues a magazine may be missing, worked out from the issues the library has: holes in its
 * numbering, or in the rhythm its dates keep. Never a definitive list, since a magazine can skip,
 * merge or renumber issues.
 */
export interface MagazineIssueGaps {
  /** Every issue the stretches may hold, including stretches past the listed ones. */
  count: number;
  /** In issue order, at most `MAGAZINE_ISSUE_GAP_LIMIT`. */
  gaps: MagazineIssueGap[];
}

export interface MagazineIssueGapsResponse {
  /** Null when the series is not a magazine, or its issues do not show a numbering or rhythm to go by. */
  issueGaps: MagazineIssueGaps | null;
}

/** A real file from a folder chosen for a magazine library, read the way a scan would read it. */
export interface MagazineIssuePreviewSample {
  /** The chosen folder the file sits in. */
  folder: string;
  /** The file's path below that folder, which is all the parser reads. */
  relativePath: string;
  issue: MagazineIssueParse;
}

export interface MagazineIssuePreview {
  samples: MagazineIssuePreviewSample[];
}
