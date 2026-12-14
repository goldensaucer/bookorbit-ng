import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { ContentFilterRules, DiscoveryRunOutcome } from '@bookorbit/types';

import { buildContentFilterClauses } from '../../common/utils/content-filter-sql.utils';
import { normalizeMetadataTextKeySql } from '../../common/utils/metadata-text-normalize.utils';
import { DB } from '../../db';
import { notInPeriodicalLibrary } from '../../db/periodical-library-sql';
import * as schema from '../../db/schema';
import {
  authors,
  bookAuthors,
  bookGenres,
  bookMetadata,
  books,
  discoveryDismissals,
  discoveryShelfEntries,
  discoverySimilarLists,
  discoveryUserState,
  discoveryWorkLookups,
  genres,
  libraries,
  readingAttempts,
  userBookRatings,
  type DiscoveryShelfEntry,
  type DiscoverySimilarBook,
  type DiscoveryUserStateRow,
  type NewDiscoveryShelfEntry,
} from '../../db/schema';
import { finishedReadScope } from '../user-book-status/finished-read-scope';

type Db = NodePgDatabase<typeof schema>;

const INSERT_CHUNK = 500;

/** Who is asking and what they may see. `libraryIds` null means every library. */
export interface DiscoveryScope {
  userId: number;
  libraryIds: number[] | null;
  contentFilters: ContentFilterRules | undefined;
}

export interface FinishedReadRow {
  /** Null once the book was deleted; the read is then known by its snapshot. */
  bookId: number | null;
  title: string | null;
  authors: string[];
  isbn: string | null;
  endedOn: string | null;
  rating: number | null;
}

export interface LibraryBookRow {
  bookId: number;
  title: string;
  subtitle: string | null;
  authors: string[];
}

export interface LookupBookRow {
  title: string | null;
  authors: string[];
  isbn: string | null;
}

export interface WorkLookupRow {
  lookupKey: string;
  workId: string | null;
  checkedAt: Date;
}

export interface SimilarListRow {
  workId: string;
  items: DiscoverySimilarBook[];
  fetchedAt: Date;
}

function parseNames(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((name): name is string => typeof name === 'string' && name.trim().length > 0);
  if (typeof value !== 'string') return [];
  try {
    return parseNames(JSON.parse(value));
  } catch {
    return [];
  }
}

@Injectable()
export class DiscoveryRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * A reader's completed reads of books, newest first, magazine issues left out. A read whose book
   * was deleted still counts, named by the snapshot taken when it went.
   */
  async findFinishedReads(scope: DiscoveryScope, limit: number): Promise<FinishedReadRow[]> {
    const contentFilters = scope.contentFilters ? buildContentFilterClauses(scope.contentFilters, this.db) : [];
    const rows = await this.db
      .select({
        bookId: readingAttempts.bookId,
        title: sql<string | null>`coalesce(${bookMetadata.title}, ${readingAttempts.bookTitleSnapshot})`,
        authors: sql<unknown>`(
          select json_agg(${authors.name} order by ${bookAuthors.displayOrder})
          from ${bookAuthors} inner join ${authors} on ${authors.id} = ${bookAuthors.authorId}
          where ${bookAuthors.bookId} = ${readingAttempts.bookId}
        )`,
        authorsSnapshot: readingAttempts.bookAuthorsSnapshot,
        isbn: sql<string | null>`coalesce(${bookMetadata.isbn13}, ${bookMetadata.isbn10})`,
        endedOn: sql<string | null>`${readingAttempts.endedOn}::text`,
        rating: sql<
          number | null
        >`coalesce(${readingAttempts.ratingExact}, ${readingAttempts.rating}, ${userBookRatings.ratingExact}, ${userBookRatings.rating})::float`,
      })
      .from(readingAttempts)
      .leftJoin(books, eq(books.id, readingAttempts.bookId))
      .leftJoin(bookMetadata, eq(bookMetadata.bookId, readingAttempts.bookId))
      .leftJoin(libraries, sql`${libraries.id} = coalesce(${books.libraryId}, ${readingAttempts.bookLibraryIdSnapshot})`)
      .leftJoin(userBookRatings, and(eq(userBookRatings.userId, readingAttempts.userId), eq(userBookRatings.bookId, readingAttempts.bookId)))
      .where(
        and(
          eq(readingAttempts.userId, scope.userId),
          eq(readingAttempts.outcome, 'completed'),
          isNull(readingAttempts.deletedAt),
          or(isNull(libraries.id), notInPeriodicalLibrary()),
          finishedReadScope(scope.libraryIds, contentFilters),
        ),
      )
      .orderBy(sql`${readingAttempts.endedOn} desc nulls last`, desc(readingAttempts.id))
      .limit(limit);

    return rows.map((row) => {
      const live = parseNames(row.authors);
      return {
        bookId: row.bookId,
        title: row.title,
        authors: live.length > 0 ? live : parseNames(row.authorsSnapshot),
        isbn: row.isbn,
        endedOn: row.endedOn,
        rating: row.rating,
      };
    });
  }

  /**
   * Books the viewer can open that carry one of these titles or one of these authors, for telling
   * which suggestions are already in the library. The caller decides what is the same book; this
   * only narrows a large library down to the few that could be.
   */
  async findLibraryBooksByTitleOrAuthor(scope: DiscoveryScope, titles: string[], authorNames: string[], limit: number): Promise<LibraryBookRow[]> {
    if (scope.libraryIds !== null && scope.libraryIds.length === 0) return [];
    const titleKeys = [...new Set(titles.map((title) => title.trim().toLowerCase()).filter(Boolean))];
    const authorKeys = [...new Set(authorNames.map((name) => name.replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean))];
    if (titleKeys.length === 0 && authorKeys.length === 0) return [];

    const candidates: SQL[] = [];
    if (titleKeys.length > 0) {
      candidates.push(sql`lower(${bookMetadata.title}) in (select unnest(${sql.param(titleKeys)}::text[]))`);
    }
    if (authorKeys.length > 0) {
      candidates.push(sql`exists (
        select 1 from ${bookAuthors} inner join ${authors} on ${authors.id} = ${bookAuthors.authorId}
        where ${bookAuthors.bookId} = ${books.id}
          and ${normalizeMetadataTextKeySql(authors.name)} in (select unnest(${sql.param(authorKeys)}::text[]))
      )`);
    }
    const contentFilters = scope.contentFilters ? buildContentFilterClauses(scope.contentFilters, this.db) : [];

    const rows = await this.db
      .select({
        bookId: books.id,
        title: bookMetadata.title,
        subtitle: bookMetadata.subtitle,
        authors: sql<unknown>`(
          select json_agg(${authors.name} order by ${bookAuthors.displayOrder})
          from ${bookAuthors} inner join ${authors} on ${authors.id} = ${bookAuthors.authorId}
          where ${bookAuthors.bookId} = ${books.id}
        )`,
      })
      .from(books)
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .where(
        and(
          scope.libraryIds === null ? undefined : inArray(books.libraryId, scope.libraryIds),
          notInPeriodicalLibrary(),
          or(...candidates),
          ...contentFilters,
        ),
      )
      .orderBy(books.id)
      .limit(limit);

    return rows.flatMap((row) =>
      row.title ? [{ bookId: row.bookId, title: row.title, subtitle: row.subtitle, authors: parseNames(row.authors) }] : [],
    );
  }

  /**
   * One book the viewer can open, as the text a Goodreads lookup needs. Null for a magazine issue
   * and for a book outside their libraries or content filters.
   */
  async findBookForLookup(scope: DiscoveryScope, bookId: number): Promise<LookupBookRow | null> {
    if (scope.libraryIds !== null && scope.libraryIds.length === 0) return null;
    const contentFilters = scope.contentFilters ? buildContentFilterClauses(scope.contentFilters, this.db) : [];

    const [row] = await this.db
      .select({
        title: bookMetadata.title,
        authors: sql<unknown>`(
          select json_agg(${authors.name} order by ${bookAuthors.displayOrder})
          from ${bookAuthors} inner join ${authors} on ${authors.id} = ${bookAuthors.authorId}
          where ${bookAuthors.bookId} = ${books.id}
        )`,
        isbn: sql<string | null>`coalesce(${bookMetadata.isbn13}, ${bookMetadata.isbn10})`,
      })
      .from(books)
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .leftJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .where(
        and(
          eq(books.id, bookId),
          scope.libraryIds === null ? undefined : inArray(books.libraryId, scope.libraryIds),
          notInPeriodicalLibrary(),
          ...contentFilters,
        ),
      )
      .limit(1);

    return row ? { title: row.title, authors: parseNames(row.authors), isbn: row.isbn } : null;
  }

  /** The genres each of these books carries. The ids are the caller's to scope: a reader's own finished books. */
  async findGenresByBookIds(bookIds: number[]): Promise<Map<number, string[]>> {
    const byBook = new Map<number, string[]>();
    if (bookIds.length === 0) return byBook;
    const rows = await this.db
      .select({ bookId: bookGenres.bookId, name: genres.name })
      .from(bookGenres)
      .innerJoin(genres, eq(genres.id, bookGenres.genreId))
      .where(inArray(bookGenres.bookId, bookIds))
      .orderBy(bookGenres.bookId, genres.name);
    for (const row of rows) {
      const names = byBook.get(row.bookId);
      if (names) names.push(row.name);
      else byBook.set(row.bookId, [row.name]);
    }
    return byBook;
  }

  async findLookups(keys: string[]): Promise<WorkLookupRow[]> {
    if (keys.length === 0) return [];
    return this.db.select().from(discoveryWorkLookups).where(inArray(discoveryWorkLookups.lookupKey, keys));
  }

  async saveLookup(lookupKey: string, workId: string | null): Promise<void> {
    const checkedAt = new Date();
    await this.db
      .insert(discoveryWorkLookups)
      .values({ lookupKey, workId, checkedAt })
      .onConflictDoUpdate({ target: discoveryWorkLookups.lookupKey, set: { workId, checkedAt } });
  }

  async findSimilarLists(workIds: string[]): Promise<SimilarListRow[]> {
    if (workIds.length === 0) return [];
    return this.db.select().from(discoverySimilarLists).where(inArray(discoverySimilarLists.workId, workIds));
  }

  async saveSimilarList(workId: string, items: DiscoverySimilarBook[]): Promise<void> {
    const fetchedAt = new Date();
    await this.db
      .insert(discoverySimilarLists)
      .values({ workId, items, fetchedAt })
      .onConflictDoUpdate({ target: discoverySimilarLists.workId, set: { items, fetchedAt } });
  }

  async findDismissedWorkIds(userId: number): Promise<string[]> {
    const rows = await this.db.select({ workId: discoveryDismissals.workId }).from(discoveryDismissals).where(eq(discoveryDismissals.userId, userId));
    return rows.map((row) => row.workId);
  }

  async addDismissal(userId: number, workId: string, title: string): Promise<void> {
    await this.db.insert(discoveryDismissals).values({ userId, workId, title }).onConflictDoNothing();
  }

  async removeDismissal(userId: number, workId: string): Promise<void> {
    await this.db.delete(discoveryDismissals).where(and(eq(discoveryDismissals.userId, userId), eq(discoveryDismissals.workId, workId)));
  }

  async clearDismissals(userId: number): Promise<void> {
    await this.db.delete(discoveryDismissals).where(eq(discoveryDismissals.userId, userId));
  }

  async findShelfEntries(userId: number, limit: number): Promise<DiscoveryShelfEntry[]> {
    return this.db
      .select()
      .from(discoveryShelfEntries)
      .where(eq(discoveryShelfEntries.userId, userId))
      .orderBy(sql`${discoveryShelfEntries.finishedOn} desc nulls last`, discoveryShelfEntries.externalId)
      .limit(limit);
  }

  /** Swaps a reader's shelves from one source for a fresh copy, all or nothing. */
  async replaceShelfEntries(userId: number, source: string, entries: Omit<NewDiscoveryShelfEntry, 'userId' | 'source'>[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(discoveryShelfEntries).where(and(eq(discoveryShelfEntries.userId, userId), eq(discoveryShelfEntries.source, source)));
      for (let from = 0; from < entries.length; from += INSERT_CHUNK) {
        const chunk = entries.slice(from, from + INSERT_CHUNK).map((entry) => ({ ...entry, userId, source }));
        await tx.insert(discoveryShelfEntries).values(chunk).onConflictDoNothing();
      }
    });
  }

  async findUserState(userId: number): Promise<DiscoveryUserStateRow | null> {
    const [row] = await this.db.select().from(discoveryUserState).where(eq(discoveryUserState.userId, userId)).limit(1);
    return row ?? null;
  }

  async saveUserState(userId: number, lastOutcome: DiscoveryRunOutcome): Promise<void> {
    const lastRefreshedAt = new Date();
    await this.db
      .insert(discoveryUserState)
      .values({ userId, lastRefreshedAt, lastOutcome })
      .onConflictDoUpdate({ target: discoveryUserState.userId, set: { lastRefreshedAt, lastOutcome } });
  }
}
