import type { MagazineIssue, MagazineIssueKind, MagazineIssueParse, MagazineMetadataSource } from '@bookorbit/types';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { bookFiles, books } from '../../db/schema/books';
import { bookSeriesMemberships } from '../../db/schema/series';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { DB } from '../../db';
import { inPeriodicalLibrary, namedBySixDigits } from '../../db/periodical-library-sql';
import * as schema from '../../db/schema';
import { magazineMetadata, type MagazineMetadata } from '../../db/schema/magazine-metadata';
import type { HandEditedIssue } from './lib/magazine-issue-naming';

type Db = NodePgDatabase<typeof schema>;
type InsertExecutor = Pick<Db, 'insert'>;

/** An issue read from a file that names an edition, with where the file is. */
export interface DetectedEdition {
  bookId: number;
  absolutePath: string;
  relativePath: string;
  kind: MagazineIssueKind;
}

export function toMagazineIssue(row: MagazineMetadata): MagazineIssue {
  return {
    issueDate: row.issueDate,
    precision: row.issueDatePrecision,
    issueNumber: row.issueNumber,
    issueVolume: row.issueVolume,
    kind: row.issueKind,
    label: row.issueLabel,
    source: row.source,
    issueEndDate: row.issueEndDate,
    issueNumberEnd: row.issueNumberEnd,
    ...(row.issueEdition ? { issueEdition: row.issueEdition } : {}),
  };
}

/** The latest hand edits of six-digit names read in each top folder: whether one tells the order is for the name reader to say. */
const SIX_DIGIT_EDITS_PER_FOLDER = 200;
/** A bound on the edits read for one library. One per name pattern, edition and kind leaves it far off. */
const HAND_EDITED_ISSUE_LIMIT = 20_000;

/** An issue read from a file, with the file it was read from. */
export interface DetectedMagazineIssue {
  bookId: number;
  primaryFileId: number;
  absolutePath: string;
  issue: MagazineIssue;
}

@Injectable()
export class MagazineMetadataRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * The issues read from the files at these paths, each the first file of its book. Issues someone
   * edited by hand are left out: a read of their file never changes them.
   */
  async findDetectedByPrimaryPaths(absolutePaths: readonly string[]): Promise<DetectedMagazineIssue[]> {
    if (absolutePaths.length === 0) return [];
    const rows = await this.db
      .select({ bookId: books.id, primaryFileId: bookFiles.id, absolutePath: bookFiles.absolutePath, issue: magazineMetadata })
      .from(bookFiles)
      .innerJoin(books, eq(books.primaryFileId, bookFiles.id))
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .where(and(inArray(bookFiles.absolutePath, [...absolutePaths]), ne(magazineMetadata.source, 'manual')));
    return rows.map((row) => ({ ...row, issue: toMagazineIssue(row.issue) }));
  }

  /**
   * A library's hand-edited issues that its titles can learn from, with their files' paths below the
   * library folder, the oldest edit first. A date counts only where it names a day, which is all a file
   * name's day can be checked against. Edits of one name pattern, edition and kind teach the same, so
   * only the latest of them is read, however many dates were accepted from covers. What a six-digit day
   * teaches rests on its own digits: of those names each top folder's latest
   * `SIX_DIGIT_EDITS_PER_FOLDER` are read.
   */
  async findHandEdited(libraryId: number): Promise<HandEditedIssue[]> {
    const path = sql`replace(${bookFiles.relPath}, '\\', '/')`;
    const result = await this.db.execute<{ path: string; issue_date: string | null; precision: string | null; kind: MagazineIssueKind }>(sql`
      with edits as (
        select
          ${magazineMetadata.id} as id,
          ${magazineMetadata.updatedAt} as updated_at,
          ${path} as path,
          ${magazineMetadata.issueDate}::text as issue_date,
          ${magazineMetadata.issueDatePrecision} as precision,
          ${magazineMetadata.issueKind} as kind,
          lower(coalesce(${magazineMetadata.issueEdition}, '')) as edition,
          ${namedBySixDigits(bookFiles.relPath)} as six_digits
        from ${magazineMetadata}
        join ${books} on ${books.id} = ${magazineMetadata.bookId}
        join ${bookFiles} on ${bookFiles.id} = ${books.primaryFileId}
        where ${books.libraryId} = ${libraryId} and ${magazineMetadata.source} = 'manual' and ${bookFiles.relPath} is not null
      ), ranked as (
        select *,
          row_number() over (
            partition by translate(lower(path), '123456789', '000000000'), edition, kind order by updated_at desc, id desc
          ) as nth_of_pattern,
          row_number() over (
            partition by case when path like '%/%' then split_part(path, '/', 1) else '' end, six_digits order by updated_at desc, id desc
          ) as nth_of_folder
        from edits
      )
      select path, issue_date, precision, kind
      from ranked
      where nth_of_pattern = 1 or (six_digits and nth_of_folder <= ${SIX_DIGIT_EDITS_PER_FOLDER})
      order by updated_at desc, id desc
      limit ${HAND_EDITED_ISSUE_LIMIT}
    `);
    return result.rows
      .reverse()
      .map((row) => ({ relativePath: row.path, issueDate: row.precision === 'day' ? row.issue_date : null, kind: row.kind }));
  }

  /** The series a book is filed under: the titles its issue belongs to. */
  async findSeriesIdsOfBook(bookId: number): Promise<number[]> {
    const rows = await this.db
      .select({ seriesId: bookSeriesMemberships.seriesId })
      .from(bookSeriesMemberships)
      .where(eq(bookSeriesMemberships.bookId, bookId));
    return rows.map((row) => row.seriesId);
  }

  /**
   * The issues of a book's title, in the book's library, that were read from files naming an edition:
   * a page of them by book id, after `afterBookId`. Hand-edited issues are left out.
   */
  async findDetectedEditionsOfTitle(bookId: number, afterBookId: number, limit: number): Promise<DetectedEdition[]> {
    const titles = this.db
      .select({ seriesId: bookSeriesMemberships.seriesId })
      .from(bookSeriesMemberships)
      .where(eq(bookSeriesMemberships.bookId, bookId));
    const library = this.db.select({ libraryId: books.libraryId }).from(books).where(eq(books.id, bookId));
    const rows = await this.db
      .selectDistinct({ bookId: books.id, absolutePath: bookFiles.absolutePath, relativePath: bookFiles.relPath, kind: magazineMetadata.issueKind })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .innerJoin(bookFiles, eq(bookFiles.id, books.primaryFileId))
      .where(
        and(
          inArray(bookSeriesMemberships.seriesId, titles),
          inArray(books.libraryId, library),
          ne(magazineMetadata.source, 'manual'),
          isNotNull(magazineMetadata.issueEdition),
          isNotNull(bookFiles.relPath),
          gt(books.id, afterBookId),
        ),
      )
      .orderBy(asc(books.id))
      .limit(limit);
    return rows.map((row) => ({ ...row, relativePath: row.relativePath! }));
  }

  /** A library's issues that were read from files naming an edition, as `findDetectedEditionsOfTitle` gives a title's. */
  async findDetectedEditionsOfLibrary(libraryId: number, afterBookId: number, limit: number): Promise<DetectedEdition[]> {
    const rows = await this.db
      .select({ bookId: books.id, absolutePath: bookFiles.absolutePath, relativePath: bookFiles.relPath, kind: magazineMetadata.issueKind })
      .from(books)
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .innerJoin(bookFiles, eq(bookFiles.id, books.primaryFileId))
      .where(
        and(
          eq(books.libraryId, libraryId),
          ne(magazineMetadata.source, 'manual'),
          isNotNull(magazineMetadata.issueEdition),
          isNotNull(bookFiles.relPath),
          gt(books.id, afterBookId),
        ),
      )
      .orderBy(asc(books.id))
      .limit(limit);
    return rows.map((row) => ({ ...row, relativePath: row.relativePath! }));
  }

  /**
   * The issues of a book's title, in the book's library, that were read from files with six digits in
   * their names: a page of them by book id, after `afterBookId`. Hand-edited issues are left out.
   */
  async findDetectedSixDigitDaysOfTitle(
    bookId: number,
    afterBookId: number,
    limit: number,
  ): Promise<Array<{ bookId: number; primaryFileId: number; relativePath: string; issue: MagazineIssue }>> {
    const titles = this.db
      .select({ seriesId: bookSeriesMemberships.seriesId })
      .from(bookSeriesMemberships)
      .where(eq(bookSeriesMemberships.bookId, bookId));
    const library = this.db.select({ libraryId: books.libraryId }).from(books).where(eq(books.id, bookId));
    const rows = await this.db
      .selectDistinct({ bookId: books.id, primaryFileId: bookFiles.id, relativePath: bookFiles.relPath, issue: magazineMetadata })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .innerJoin(bookFiles, eq(bookFiles.id, books.primaryFileId))
      .where(
        and(
          inArray(bookSeriesMemberships.seriesId, titles),
          inArray(books.libraryId, library),
          ne(magazineMetadata.source, 'manual'),
          namedBySixDigits(bookFiles.relPath),
          gt(books.id, afterBookId),
        ),
      )
      .orderBy(asc(books.id))
      .limit(limit);
    return rows.map((row) => ({ ...row, relativePath: row.relativePath!, issue: toMagazineIssue(row.issue) }));
  }

  /** Sets the kind of issues read from files, leaving every hand-edited one. Resolves how many changed. */
  async setDetectedKind(bookIds: readonly number[], kind: MagazineIssueKind): Promise<number> {
    if (bookIds.length === 0) return 0;
    const changed = await this.db
      .update(magazineMetadata)
      .set({ issueKind: kind, updatedAt: new Date() })
      .where(and(inArray(magazineMetadata.bookId, [...bookIds]), ne(magazineMetadata.source, 'manual'), ne(magazineMetadata.issueKind, kind)))
      .returning({ id: magazineMetadata.id });
    return changed.length;
  }

  /**
   * Stores an issue read from a file; an issue someone edited by hand is never overwritten. Resolves
   * true only when the stored issue was added or changed.
   */
  async upsertDetected(bookId: number, issue: MagazineIssueParse, source: Exclude<MagazineMetadataSource, 'manual'>): Promise<boolean> {
    const fields = {
      issueDate: issue.issueDate,
      issueDatePrecision: issue.precision,
      issueNumber: issue.issueNumber,
      issueVolume: issue.issueVolume,
      issueKind: issue.kind,
      issueLabel: issue.label,
      issueEndDate: issue.issueEndDate ?? null,
      issueNumberEnd: issue.issueNumberEnd ?? null,
      issueEdition: issue.issueEdition ?? null,
      source,
    };
    const written = await this.db
      .insert(magazineMetadata)
      .values({ bookId, ...fields })
      .onConflictDoUpdate({
        target: magazineMetadata.bookId,
        set: { ...fields, updatedAt: new Date() },
        setWhere: and(
          ne(magazineMetadata.source, 'manual'),
          sql`(${magazineMetadata.issueDate}, ${magazineMetadata.issueDatePrecision}, ${magazineMetadata.issueNumber}, ${magazineMetadata.issueVolume}, ${magazineMetadata.issueKind}, ${magazineMetadata.issueLabel}, ${magazineMetadata.issueEndDate}, ${magazineMetadata.issueNumberEnd}, ${magazineMetadata.issueEdition}, ${magazineMetadata.source})
            is distinct from (excluded.issue_date, excluded.issue_date_precision, excluded.issue_number, excluded.issue_volume, excluded.issue_kind, excluded.issue_label, excluded.issue_end_date, excluded.issue_number_end, excluded.issue_edition, excluded.source)`,
        ),
      })
      .returning({ id: magazineMetadata.id });
    return written.length > 0;
  }

  /** Stores an issue someone entered. Scans keep it, and only `deleteManual` hands the issue back to its file. */
  async upsertManual(bookId: number, issue: MagazineIssue, executor: InsertExecutor = this.db): Promise<void> {
    const fields = {
      issueDate: issue.issueDate,
      issueDatePrecision: issue.precision,
      issueNumber: issue.issueNumber,
      issueVolume: issue.issueVolume,
      issueKind: issue.kind,
      issueLabel: issue.label,
      issueEndDate: issue.issueEndDate ?? null,
      issueNumberEnd: issue.issueNumberEnd ?? null,
      issueEdition: issue.issueEdition ?? null,
      source: 'manual' as const,
    };
    await executor
      .insert(magazineMetadata)
      .values({ bookId, ...fields })
      .onConflictDoUpdate({ target: magazineMetadata.bookId, set: { ...fields, updatedAt: new Date() } });
  }

  /** Drops a hand-edited issue so the next read of its file decides it. Resolves whether there was one. */
  async deleteManual(bookId: number): Promise<boolean> {
    const deleted = await this.db
      .delete(magazineMetadata)
      .where(and(eq(magazineMetadata.bookId, bookId), eq(magazineMetadata.source, 'manual')))
      .returning({ id: magazineMetadata.id });
    return deleted.length > 0;
  }

  /** A hand-edited issue with its book's series index, which says how the edit ordered it. */
  async findManual(bookId: number): Promise<{ issue: MagazineIssue; seriesIndex: string | null } | null> {
    const [row] = await this.db
      .select({ issue: magazineMetadata, seriesIndex: schema.bookMetadata.seriesIndex })
      .from(magazineMetadata)
      .leftJoin(schema.bookMetadata, eq(schema.bookMetadata.bookId, magazineMetadata.bookId))
      .where(and(eq(magazineMetadata.bookId, bookId), eq(magazineMetadata.source, 'manual')));
    return row ? { issue: toMagazineIssue(row.issue), seriesIndex: row.seriesIndex } : null;
  }

  /** The path of the book's file below its library folder, for a book in a newspaper library. Null otherwise. */
  async findNewspaperFilePath(bookId: number): Promise<string | null> {
    const [row] = await this.db
      .select({ relativePath: bookFiles.relPath })
      .from(books)
      .innerJoin(schema.libraries, eq(schema.libraries.id, books.libraryId))
      .innerJoin(bookFiles, eq(bookFiles.id, books.primaryFileId))
      .where(and(eq(books.id, bookId), eq(schema.libraries.contentType, 'newspapers')));
    return row?.relativePath ?? null;
  }

  /** Whether the book's library is a newspaper library, where a day's files carry an edition. */
  async isInNewspaperLibrary(bookId: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: schema.books.id })
      .from(schema.books)
      .innerJoin(schema.libraries, eq(schema.libraries.id, schema.books.libraryId))
      .where(and(eq(schema.books.id, bookId), eq(schema.libraries.contentType, 'newspapers')));
    return row !== undefined;
  }

  async isInMagazineLibrary(bookId: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: schema.books.id })
      .from(schema.books)
      .innerJoin(schema.libraries, eq(schema.libraries.id, schema.books.libraryId))
      .where(and(eq(schema.books.id, bookId), inPeriodicalLibrary()));
    return row !== undefined;
  }

  /**
   * Whether another issue of this book's magazine is ordered by its date (its series index starts
   * with its issue year), which makes the run a dated one. A run with none is ordered by number.
   */
  async runOrdersByDate(bookId: number): Promise<boolean> {
    const result = await this.db.execute<{ dated: boolean }>(sql`
      select exists (
        select 1
        from ${bookSeriesMemberships} own
        join ${bookSeriesMemberships} other on other.series_id = own.series_id and other.book_id <> own.book_id
        join ${magazineMetadata} issue on issue.book_id = other.book_id
        where own.book_id = ${bookId}
          and issue.issue_date is not null
          and split_part(other.series_index, '.', 1) = to_char(issue.issue_date, 'YYYY')
      ) as dated
    `);
    return result.rows[0]?.dated === true;
  }

  async findByBookId(bookId: number): Promise<MagazineIssue | null> {
    const [row] = await this.db.select().from(magazineMetadata).where(eq(magazineMetadata.bookId, bookId));
    return row ? toMagazineIssue(row) : null;
  }

  async findByBookIds(bookIds: readonly number[]): Promise<Map<number, MagazineIssue>> {
    if (bookIds.length === 0) return new Map();
    const rows = await this.db
      .select()
      .from(magazineMetadata)
      .where(inArray(magazineMetadata.bookId, [...bookIds]));
    return new Map(rows.map((row) => [row.bookId, toMagazineIssue(row)]));
  }

  /**
   * The series that are magazines. Their indexes are issue dates, so number gaps between them mean
   * nothing and are not reported.
   */
  async findMagazineSeriesIds(seriesIds: readonly number[]): Promise<Set<number>> {
    if (seriesIds.length === 0) return new Set();
    // One issue answers for a series, so a run of thousands is not read to say yes.
    const hasIssue = sql`exists (
      select 1 from ${bookSeriesMemberships}
      inner join ${magazineMetadata} on ${magazineMetadata.bookId} = ${bookSeriesMemberships.bookId}
      where ${bookSeriesMemberships.seriesId} = ${schema.bookSeries.id}
    )`;
    const rows = await this.db
      .select({ seriesId: schema.bookSeries.id })
      .from(schema.bookSeries)
      .where(and(inArray(schema.bookSeries.id, [...seriesIds]), hasIssue));
    return new Set(rows.map((row) => row.seriesId));
  }

  /** Puts each book's issue on its card in one query; books that are not magazine issues are left as they are. */
  async attachToCards(cards: Array<{ id: number; magazineIssue?: MagazineIssue | null }>): Promise<void> {
    const issues = await this.findByBookIds(cards.map((card) => card.id));
    if (issues.size === 0) return;
    for (const card of cards) {
      const issue = issues.get(card.id);
      if (issue) card.magazineIssue = issue;
    }
  }
}
