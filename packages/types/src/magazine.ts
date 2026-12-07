export const LIBRARY_CONTENT_TYPES = ["books", "magazines"] as const;
export type LibraryContentType = (typeof LIBRARY_CONTENT_TYPES)[number];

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

/**
 * The issue as a file name part: sorts by date in a file browser and reads back to the same issue,
 * so renaming never changes what a later scan finds (`2024-03`, `2026-11 November-December`,
 * `2023-12 Winter`, `2024 Q2`, `2024-W12`, `2024 #25`, `2024 Special`). A date found inside the file
 * stays out when the issue is numbered: a date in the name would take over the order on the next scan.
 */
export function formatMagazineIssueKey(
  issue: Pick<MagazineIssue, "issueDate" | "precision" | "issueNumber" | "issueVolume" | "kind" | "label"> &
    Partial<Pick<MagazineIssue, "source">>,
): string | null {
  const parts: string[] = [];
  const dateOrdersIssue = issue.source !== "embedded" || (!issue.issueNumber && !issue.issueVolume);
  if (issue.issueDate && issue.precision && dateOrdersIssue) {
    const [year, month] = issue.issueDate.split("-");
    const qualifier = issue.label?.split(" ")[0] ?? "";
    switch (issue.precision) {
      case "day":
        parts.push(issue.issueDate);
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
        parts.push(`${year}-${month} ${qualifier}`);
        break;
      case "quarter":
        parts.push(`${year} Q${Math.floor((Number(month) - 1) / 3) + 1}`);
        break;
      case "year":
        parts.push(year);
        break;
    }
  }
  if (issue.issueVolume && issue.issueNumber) parts.push(`Vol. ${issue.issueVolume} No. ${issue.issueNumber}`);
  else if (issue.issueNumber) parts.push(`#${issue.issueNumber}`);
  else if (issue.issueVolume) parts.push(`Vol. ${issue.issueVolume}`);
  const kindWord = ISSUE_KIND_FILE_WORDS[issue.kind];
  if (kindWord) parts.push(kindWord);
  return parts.length > 0 ? parts.join(" ") : null;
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
