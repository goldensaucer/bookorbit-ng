import { PERIODICAL_LIBRARY_CONTENT_TYPES } from '@bookorbit/types';
import { inArray, notInArray, sql, type SQL } from 'drizzle-orm';

import { books, libraries, magazineMetadata } from './schema';

/** The content types of libraries whose files are issues, quoted for raw SQL: `'magazines', 'newspapers'`. */
export const PERIODICAL_CONTENT_TYPES_SQL = PERIODICAL_LIBRARY_CONTENT_TYPES.map((type) => `'${type}'`).join(', ');

/** The library is a magazine or newspaper library: its files are issues. */
export function inPeriodicalLibrary(): SQL {
  return inArray(libraries.contentType, [...PERIODICAL_LIBRARY_CONTENT_TYPES]);
}

/**
 * Orders the files of one day after their shared series index: the paper itself, its named editions
 * A to Z, then its supplements A to Z. Only a newspaper's files have an edition, so issues without one
 * keep the order they had. The same in both directions: the paper leads its day in a newest-first list too.
 */
export function sameDayIssueOrderBy(): SQL[] {
  const ofBook = (value: SQL) => sql`(select ${value} from ${magazineMetadata} where ${magazineMetadata.bookId} = ${books.id})`;
  return [
    sql`${ofBook(sql`case when ${magazineMetadata.issueEdition} is null then 0 when ${magazineMetadata.issueKind} = 'supplement' then 2 else 1 end`)} asc nulls first`,
    sql`${ofBook(sql`lower(${magazineMetadata.issueEdition})`)} asc nulls first`,
  ];
}

/** The library holds books, not issues. */
export function notInPeriodicalLibrary(): SQL {
  return notInArray(libraries.contentType, [...PERIODICAL_LIBRARY_CONTENT_TYPES]);
}
