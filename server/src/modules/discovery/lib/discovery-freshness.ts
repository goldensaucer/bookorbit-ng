const DAY_MS = 24 * 60 * 60 * 1000;
/** A book Goodreads had no match for is asked about again after this long, in case it has been added. */
const LOOKUP_RETRY_MS = 30 * DAY_MS;
/** Reader lists drift slowly, so a stored one is read again only after this long. */
const LIST_MAX_AGE_MS = 90 * DAY_MS;

function olderThan(date: Date, ms: number, now: number): boolean {
  return now - date.getTime() > ms;
}

/** Whether a work lookup should be asked again: only one that found nothing ever is. */
export function lookupNeedsAsking(row: { workId: string | null; checkedAt: Date } | undefined, now: number = Date.now()): boolean {
  return !row || (row.workId === null && olderThan(row.checkedAt, LOOKUP_RETRY_MS, now));
}

export function listIsStale(row: { fetchedAt: Date }, now: number = Date.now()): boolean {
  return olderThan(row.fetchedAt, LIST_MAX_AGE_MS, now);
}
