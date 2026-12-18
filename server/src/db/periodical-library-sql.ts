import { PERIODICAL_LIBRARY_CONTENT_TYPES } from '@bookorbit/types';
import { inArray, notInArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';

import { books, libraries } from './schema';

/** The content types of libraries whose files are issues, quoted for raw SQL: `'magazines', 'newspapers'`. */
export const PERIODICAL_CONTENT_TYPES_SQL = PERIODICAL_LIBRARY_CONTENT_TYPES.map((type) => `'${type}'`).join(', ');

/** The library is a magazine or newspaper library: its files are issues. */
export function inPeriodicalLibrary(): SQL {
  return inArray(libraries.contentType, [...PERIODICAL_LIBRARY_CONTENT_TYPES]);
}

/**
 * An issue's place among the files of its day, read off its `magazine_metadata` row: null for the paper
 * itself, then named editions A to Z, then supplements A to Z. The leading digit keeps the two apart
 * whatever the edition is called. Only a newspaper's files have an edition, so every other issue is null.
 */
export const SAME_DAY_ISSUE_KEY_SQL = `case when magazine_metadata.issue_edition is null then null else (case when magazine_metadata.issue_kind = 'supplement' then '2' else '1' end) || lower(magazine_metadata.issue_edition) end`;

/** {@link SAME_DAY_ISSUE_KEY_SQL} for a query that joins `magazine_metadata`. Sort it ascending, nulls first. */
export function sameDayIssueKey(): SQL<string | null> {
  return sql.raw(SAME_DAY_ISSUE_KEY_SQL) as SQL<string | null>;
}

/**
 * Orders the files of one day after their shared series index, in any query over `books`. Only a row
 * in a newspaper library looks its issue up, so a listing of books or magazines pays one hashed test
 * per row and no more, and keeps the order it had. The same in both directions: the paper leads its
 * day in a newest-first list too.
 */
export function sameDayIssueOrderBy(): SQL[] {
  return [
    sql.raw(
      `case when books.library_id in (select libraries.id from libraries where libraries.content_type = 'newspapers') then (select ${SAME_DAY_ISSUE_KEY_SQL} from magazine_metadata where magazine_metadata.book_id = books.id) end asc nulls first`,
    ),
  ];
}

/** {@link sameDayIssueOrderBy} for a query that joins `magazine_metadata`. */
export function sameDayIssueOrderByJoined(): SQL[] {
  return [sql`${sameDayIssueKey()} asc nulls first`];
}

/**
 * The path has a run of exactly six digits, which a newspaper's file name can give as its day. It
 * narrows the rows; whether the digits are a day is for the name reader to say.
 */
export function namedBySixDigits(path: AnyColumn): SQL {
  return sql`${path} ~ '(^|[^0-9])[0-9]{6}([^0-9]|$)'`;
}

/** The book is in a library of books, for a query over `books` that does not join `libraries`. */
export function bookNotInPeriodicalLibrary(): SQL {
  return sql`${books.libraryId} not in (select ${libraries.id} from ${libraries} where ${inPeriodicalLibrary()})`;
}

/** The library holds books, not issues. */
export function notInPeriodicalLibrary(): SQL {
  return notInArray(libraries.contentType, [...PERIODICAL_LIBRARY_CONTENT_TYPES]);
}
