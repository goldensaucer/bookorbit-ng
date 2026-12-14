import {
  isMagazineIssueEnd,
  isMagazineIssueNumberEnd,
  isMagazineIssueOrderedByNumber,
  isMagazineIssuePeriodStart,
  magazineIssueLabel,
  magazineIssueNumberSortKey,
  magazineIssueSortKey,
  type BookMetadataLockField,
  type MagazineIssue,
  type MagazineIssueInput,
  type MagazineIssueParse,
} from '@bookorbit/types';

/** An issue someone entered, ready to store, with the series index that orders it. */
export interface ManualMagazineIssue {
  issue: MagazineIssue;
  sortKey: string | null;
}

export type ManualMagazineIssueRead = { ok: true; value: ManualMagazineIssue } | { ok: false; reason: string };

type IssueFacts = Pick<MagazineIssue, 'issueDate' | 'precision' | 'issueNumber' | 'issueVolume'>;

function wholeNumber(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? String(Number(trimmed)) : null;
}

/** An issue's series index: by its numbers when its run is ordered that way and it has any, else by its date. */
export function manualIssueSortKey(issue: IssueFacts, orderedByNumber: boolean): string | null {
  return (orderedByNumber ? magazineIssueNumberSortKey(issue) : null) ?? magazineIssueSortKey(issue);
}

/**
 * Whether an edit orders its issue by number. Only when no other issue of the magazine is ordered
 * by date and this one already was by number (or had no place): a run like Nintendo Power, ordered
 * by volume, keeps its order when an issue gains a date, while an issue that sorted by its number
 * among dated issues moves to its date once it has one.
 */
export function editOrdersByNumber(runOrdersByDate: boolean, seriesIndex: string | null, previous: MagazineIssue | null): boolean {
  if (runOrdersByDate) return false;
  if (seriesIndex === null) return true;
  return previous !== null && isMagazineIssueOrderedByNumber(seriesIndex, previous);
}

/**
 * Reads an issue as a person entered it into the issue to store: numbers lose leading zeros, an
 * empty label takes the one the facts give, and a date must start the period its precision names,
 * the way a scan stores it, so ordering and labels read the same as for issues read from files.
 * The end of a double issue must follow what it ends: a later day or month, a higher number.
 */
export function readManualMagazineIssue(input: MagazineIssueInput, orderedByNumber: boolean): ManualMagazineIssueRead {
  const issueDate = input.issueDate?.trim() || null;
  const precision = input.precision ?? null;
  if ((issueDate === null) !== (precision === null)) {
    return { ok: false, reason: 'An issue date and its precision are given together or not at all' };
  }
  if (issueDate !== null && precision !== null && !isMagazineIssuePeriodStart(issueDate, precision)) {
    return { ok: false, reason: `The issue date must be the first day of its ${precision}` };
  }
  const issueEndDate = input.issueEndDate?.trim() || null;
  if (issueEndDate !== null && (issueDate === null || precision === null || !isMagazineIssueEnd(issueDate, precision, issueEndDate))) {
    return { ok: false, reason: 'A double issue ends on a later day, or in a later month, than it starts' };
  }
  const issueNumber = wholeNumber(input.issueNumber);
  const issueNumberEnd = wholeNumber(input.issueNumberEnd ?? null);
  if (issueNumberEnd !== null && !isMagazineIssueNumberEnd(issueNumber, issueNumberEnd)) {
    return { ok: false, reason: 'The second number of a double issue comes after its first' };
  }
  const issueEdition = input.issueEdition?.trim() || null;
  const facts = {
    issueDate,
    precision,
    issueNumber,
    issueVolume: wholeNumber(input.issueVolume),
    issueEndDate,
    issueNumberEnd,
    ...(issueEdition ? { issueEdition } : {}),
  };
  const label = input.label?.trim() || magazineIssueLabel(facts);
  return {
    ok: true,
    value: {
      issue: { ...facts, kind: input.kind, label, source: 'manual' },
      sortKey: manualIssueSortKey(facts, orderedByNumber),
    },
  };
}

/**
 * A hand-edited issue in the shape a scan reads, so a later read of its file keeps what the person
 * chose. Its book's series index says whether the edit ordered it by number, which the issue row
 * does not record.
 */
export function manualIssueAsParse(issue: MagazineIssue, magazineName: string | null, seriesIndex: string | null): MagazineIssueParse {
  return {
    magazineName,
    issueDate: issue.issueDate,
    precision: issue.precision,
    issueNumber: issue.issueNumber,
    issueVolume: issue.issueVolume,
    kind: issue.kind,
    label: issue.label,
    issueEndDate: issue.issueEndDate ?? null,
    issueNumberEnd: issue.issueNumberEnd ?? null,
    ...(issue.issueEdition ? { issueEdition: issue.issueEdition } : {}),
    sortKey: manualIssueSortKey(issue, isMagazineIssueOrderedByNumber(seriesIndex, issue)),
  };
}

export interface IssueBookFields {
  title: string | null;
  seriesName: string | null;
  seriesIndex: string | null;
  publishedDate: string | null;
  lockedFields: readonly BookMetadataLockField[];
}

export interface IssueBookFieldUpdate {
  title?: string;
  seriesIndex?: string | null;
  publishedDate?: string;
}

/**
 * The title a scan gives a book once its file's name reads as an issue: the scan writes it whatever
 * the title was, so a file dated by reading its name one way gets it too. Null where the title is locked.
 */
export function titleForIssueReadFromName(book: IssueBookFields, label: string | null): string | null {
  return label && book.seriesName && !book.lockedFields.includes('title') ? `${book.seriesName} - ${label}` : null;
}

/**
 * The book fields that follow an edited issue. The series index always does, since it is the
 * issue's place in its magazine. The title and published date follow only while they still read
 * what the previous issue gave them, so a title or date someone chose stays. Locked fields stay.
 */
export function bookFieldsForEditedIssue(book: IssueBookFields, previous: MagazineIssue | null, next: ManualMagazineIssue): IssueBookFieldUpdate {
  const locked = new Set<string>(book.lockedFields);
  const update: IssueBookFieldUpdate = {};
  if (book.seriesName && !locked.has('seriesIndex') && (book.seriesIndex ?? null) !== next.sortKey) {
    update.seriesIndex = next.sortKey;
  }
  const nextLabel = next.issue.label;
  if (
    book.seriesName &&
    nextLabel &&
    previous?.label &&
    previous.label !== nextLabel &&
    !locked.has('title') &&
    book.title === `${book.seriesName} - ${previous.label}`
  ) {
    update.title = `${book.seriesName} - ${nextLabel}`;
  }
  const nextDate = next.issue.issueDate;
  if (
    nextDate &&
    book.publishedDate !== nextDate &&
    !locked.has('publishedYear') &&
    (book.publishedDate === null || book.publishedDate === previous?.issueDate)
  ) {
    update.publishedDate = nextDate;
  }
  return update;
}
