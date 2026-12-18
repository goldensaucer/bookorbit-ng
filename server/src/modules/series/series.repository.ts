import { Inject, Injectable } from '@nestjs/common';
import { SQL, and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, ne, notExists, or, sql } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';

import {
  type ContentFilterRules,
  type IssueMonthCount,
  type IssueMonths,
  type IssuePeriod,
  type SeriesBookSort,
  type SeriesUnit,
  type SeriesUnitClass,
  issuePeriodMonth,
  issuePeriodOf,
  isUnplacedInSeries,
  seriesRunOf,
  seriesUnitClass,
} from '@bookorbit/types';
import { buildContentFilterClauses } from '../../common/utils/content-filter-sql.utils';
import { accentInsensitiveIlike, buildSearchPattern } from '../../common/utils/accent-insensitive-search.utils';
import { compareSeriesIndexSql, compareSeriesVolumeSql, seriesIndexOrderBy } from '../../common/utils/series-index-sql.utils';
import { seriesUnitClassFilter } from '../../common/utils/series-unit.utils';
import { DB } from '../../db';
import { bookPublicationDateOrderBy } from '../../db/book-publication-date-sql';
import { workKeySql } from '../../db/book-work-key';
import { LINK_FOLDED_BY_PREFERENCE_SQL, LINK_FOLDED_COUNT_SQL, linkMembersCte } from '../../db/link-collapse-sql';
import {
  inPeriodicalLibrary,
  namedBySixDigits,
  sameDayIssueKey,
  sameDayIssueOrderBy,
  sameDayIssueOrderByJoined,
} from '../../db/periodical-library-sql';
import { seriesHasGapsSql } from '../../db/series-gaps-sql';
import * as schema from '../../db/schema';
import {
  authors,
  bookAuthors,
  bookFiles,
  bookMetadata,
  books,
  bookSeries,
  bookSeriesMemberships,
  libraries,
  magazineMetadata,
  userBookStatus,
} from '../../db/schema';
import type { RunIssue } from '../magazine/lib/magazine-issue-gaps';
import type { SeriesListSort, SortDirection } from './dto/list-series.dto';

type Db = NodePgDatabase<typeof schema>;

type SeriesSummaryRow = {
  id: number;
  name: string;
  bookCount: number;
  /** Books counted once per work: linked editions count as one. */
  workCount: number;
  readCount: number;
  readingCount: number;
  chapterCount: number;
  issueCount: number;
  chapterReadCount: number;
  /** Books with neither a unit nor a number; see `isUnplacedInSeries`. */
  unplacedCount: number;
  unplacedReadCount: number;
  expectedBookCount: number | null;
  authors: string[];
  coverBookIds: number[];
  lastAddedAt: string | null;
  members: SeriesMemberRow[];
  membersTruncated: boolean;
  libraryNames: string[];
};

export type SeriesVolumeMember = {
  seriesIndex: string | null;
  unit: SeriesUnit | null;
  /** The run a chapter or issue belongs to. */
  volumeIndex?: string | null;
  status: string | null;
};

/** One book of a series, as the list needs it to draw the volume ladder. */
export type SeriesMemberRow = SeriesVolumeMember & {
  bookId: number;
  title: string | null;
};

export type SeriesLadderRow = {
  id: number;
  name: string;
  expectedBookCount: number | null;
  members: SeriesMemberRow[];
  membersTruncated: boolean;
};

export type SeriesFacetRow = {
  all: number;
  notStarted: number;
  inProgress: number;
  complete: number;
  hasGaps: number;
};

/**
 * Books of one series the list will read to build its ladder. Far above any real series length,
 * and only a backstop: a series past it reports its counts but no ladder detail and no gaps,
 * because naming a volume missing needs every sibling in hand.
 */
const SERIES_MEMBER_SCAN_LIMIT = 400;
const SERIES_COVER_ID_LIMIT = 9;

/** `isUnplacedInSeries` over the memberships. */
const unplacedInSeries = and(isNull(bookSeriesMemberships.seriesUnit), isNull(bookSeriesMemberships.seriesIndex))!;

/** One series' books as the series page lists them, before paging. */
export type SeriesBookListing = {
  seriesId: number;
  sort: SeriesBookSort;
  order: SortDirection;
  libraryIds: number[];
  contentFilters?: ContentFilterRules;
  /** Fold linked editions into the one this user read last, else the main one. */
  collapseLinked?: { userId: number };
  /** Only volumes (with unclassified books) or only chapters and issues; omitted lists all. */
  unitClass?: SeriesUnitClass;
  /** Only the issues dated in this month, or only the undated ones: how a long newspaper is paged. */
  issuePeriod?: IssuePeriod;
};

export type SeriesNextBookRow = {
  bookId: number;
  title: string | null;
  seriesIndex: string | null;
  seriesUnit: SeriesUnit | null;
  seriesVolumeIndex: string | null;
  fileId: number;
  format: string | null;
  issueLabel: string | null;
};

type SeriesDetailRow = {
  id: number;
  name: string;
  bookCount: number;
  workCount: number;
  readCount: number;
  expectedBookCount: number | null;
  authors: string[];
  indices: string[];
  /** Absent when every listed book is a newspaper's: its issues are counted a file each, so its run is not read for them. */
  members?: SeriesVolumeMember[];
  /** Some of the listed books sit in a newspaper library. */
  newspaper?: boolean;
};

@Injectable()
export class SeriesRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  private buildLibraryFilter(libraryIds: number[]): SQL {
    return inArray(books.libraryId, libraryIds);
  }

  private buildAuthorNameMatchCondition(pattern: string): SQL {
    return sql`${books.id} IN (
      SELECT ${bookAuthors.bookId} FROM ${bookAuthors}
      INNER JOIN ${authors} ON ${authors.id} = ${bookAuthors.authorId}
      WHERE ${accentInsensitiveIlike(authors.name, pattern)}
    )`;
  }

  async findPage(params: {
    q?: string;
    page: number;
    size: number;
    sort: SeriesListSort;
    order: SortDirection;
    libraryIds: number[];
    userId: number;
    completionStatus?: string;
    author?: string;
    contentFilters?: ContentFilterRules;
  }): Promise<{ items: SeriesSummaryRow[]; total: number; facets: SeriesFacetRow; page: number; size: number }> {
    const libraryFilter = this.buildLibraryFilter(params.libraryIds);
    const filterClauses = params.contentFilters ? buildContentFilterClauses(params.contentFilters, this.db) : [];

    const conditions: SQL[] = [libraryFilter, ...filterClauses];

    if (params.q) {
      const qPattern = buildSearchPattern(params.q);
      const authorNameMatch = this.buildAuthorNameMatchCondition(qPattern);
      conditions.push(sql`(${accentInsensitiveIlike(bookSeries.name, qPattern)} OR ${authorNameMatch})`);
    }

    if (params.author) {
      const authorPattern = buildSearchPattern(params.author);
      conditions.push(this.buildAuthorNameMatchCondition(authorPattern));
    }

    const baseWhere = and(...conditions)!;

    const bookCountExpr = sql<number>`count(distinct ${books.id})::int`;
    const readCountExpr = sql<number>`count(distinct CASE WHEN ${userBookStatus.status} = 'read' THEN ${books.id} END)::int`;
    const readingCountExpr = sql<number>`count(distinct CASE WHEN ${userBookStatus.status} = 'reading' THEN ${books.id} END)::int`;
    const lastAddedExpr = sql<string | null>`max(${books.addedAt})::text`;
    const readProgressExpr = sql<number>`
      CASE WHEN count(distinct ${books.id}) = 0 THEN 0
      ELSE (count(distinct CASE WHEN ${userBookStatus.status} = 'read' THEN ${books.id} END)::float / count(distinct ${books.id})::float)
      END`;
    const nameExpr = sql<string>`${bookSeries.name}`;

    const hasGapsExpr = seriesHasGapsSql();
    const completionHaving = this.buildCompletionHaving(params.completionStatus, bookCountExpr, readCountExpr, hasGapsExpr);
    const sortExpr = this.buildSortExpression(params.sort, params.order, nameExpr, bookCountExpr, lastAddedExpr, readProgressExpr, params.q);

    // Facets are counted before the completion filter, so the tab a user is standing on can
    // still show what the other tabs hold. One pass replaces the separate total query.
    const facetSource = this.db
      // Raw SQL selected through a subquery has to carry its own alias, or referencing it
      // from the outer FILTER throws before a query is ever sent.
      .select({
        bookCount: bookCountExpr.as('book_count'),
        readCount: readCountExpr.as('read_count'),
        hasGaps: hasGapsExpr.as('has_gaps'),
      })
      .from(books)
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookSeries, eq(bookSeries.id, bookSeriesMemberships.seriesId))
      .leftJoin(userBookStatus, and(eq(userBookStatus.bookId, books.id), eq(userBookStatus.userId, params.userId)))
      .where(baseWhere)
      .groupBy(bookSeries.id, bookSeries.name, bookSeries.expectedBookCount)
      .as('series_groups');

    const facetQuery = this.db
      .select({
        all: sql<number>`count(*)::int`,
        notStarted: sql<number>`count(*) FILTER (WHERE ${facetSource.readCount} = 0)::int`,
        inProgress: sql<number>`count(*) FILTER (WHERE ${facetSource.readCount} > 0 AND ${facetSource.readCount} < ${facetSource.bookCount})::int`,
        complete: sql<number>`count(*) FILTER (WHERE ${facetSource.readCount} = ${facetSource.bookCount})::int`,
        hasGaps: sql<number>`count(*) FILTER (WHERE ${facetSource.hasGaps})::int`,
      })
      .from(facetSource);

    const dataQuery = this.db
      .select({
        id: bookSeries.id,
        name: bookSeries.name,
        bookCount: bookCountExpr,
        readCount: readCountExpr,
        readingCount: readingCountExpr,
        chapterCount: sql<number>`count(distinct CASE WHEN ${bookSeriesMemberships.seriesUnit} = 'chapter' THEN ${books.id} END)::int`,
        issueCount: sql<number>`count(distinct CASE WHEN ${bookSeriesMemberships.seriesUnit} = 'issue' THEN ${books.id} END)::int`,
        chapterReadCount: sql<number>`count(distinct CASE WHEN ${userBookStatus.status} = 'read' AND ${bookSeriesMemberships.seriesUnit} IN ('chapter', 'issue') THEN ${books.id} END)::int`,
        unplacedCount: sql<number>`count(distinct CASE WHEN ${unplacedInSeries} THEN ${books.id} END)::int`,
        unplacedReadCount: sql<number>`count(distinct CASE WHEN ${userBookStatus.status} = 'read' AND ${unplacedInSeries} THEN ${books.id} END)::int`,
        expectedBookCount: bookSeries.expectedBookCount,
        lastAddedAt: lastAddedExpr,
      })
      .from(books)
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookSeries, eq(bookSeries.id, bookSeriesMemberships.seriesId))
      .leftJoin(userBookStatus, and(eq(userBookStatus.bookId, books.id), eq(userBookStatus.userId, params.userId)))
      .where(baseWhere)
      .groupBy(bookSeries.id, bookSeries.name, bookSeries.expectedBookCount)
      .$dynamic();

    if (completionHaving) {
      dataQuery.having(completionHaving);
    }

    dataQuery.orderBy(...sortExpr);
    dataQuery.limit(params.size);
    dataQuery.offset(params.page * params.size);

    const [facetResult, seriesRows] = await Promise.all([facetQuery, dataQuery]);
    const facets: SeriesFacetRow = facetResult[0] ?? { all: 0, notStarted: 0, inProgress: 0, complete: 0, hasGaps: 0 };
    const total = this.totalForStatus(facets, params.completionStatus);

    if (seriesRows.length === 0) {
      return { items: [], total, facets, page: params.page, size: params.size };
    }

    const seriesIds = seriesRows.map((row) => row.id);
    const [authorData, coverData, memberData, workCounts] = await Promise.all([
      this.fetchAuthorsForSeries(seriesIds, params.libraryIds, params.contentFilters),
      this.fetchCoverBookIds(seriesIds, params.libraryIds, params.contentFilters),
      this.fetchSeriesMembers(seriesIds, params.libraryIds, params.userId, params.contentFilters),
      this.fetchWorkCounts(seriesIds, params.libraryIds, params.contentFilters),
    ]);

    const items: SeriesSummaryRow[] = seriesRows.map((row) => {
      const members = memberData.get(row.id);
      return {
        id: row.id,
        name: row.name,
        bookCount: row.bookCount,
        workCount: workCounts.get(row.id) ?? row.bookCount,
        readCount: row.readCount,
        readingCount: row.readingCount,
        chapterCount: Number(row.chapterCount),
        issueCount: Number(row.issueCount),
        chapterReadCount: Number(row.chapterReadCount),
        unplacedCount: Number(row.unplacedCount),
        unplacedReadCount: Number(row.unplacedReadCount),
        expectedBookCount: row.expectedBookCount ?? null,
        authors: authorData.get(row.id) ?? [],
        coverBookIds: coverData.get(row.id) ?? [],
        lastAddedAt: row.lastAddedAt,
        members: members?.rows ?? [],
        membersTruncated: members?.truncated ?? false,
        libraryNames: members?.libraryNames ?? [],
      };
    });

    return { items, total, facets, page: params.page, size: params.size };
  }

  private totalForStatus(facets: SeriesFacetRow, status: string | undefined): number {
    switch (status) {
      case 'not_started':
        return facets.notStarted;
      case 'in_progress':
        return facets.inProgress;
      case 'complete':
        return facets.complete;
      case 'has_gaps':
        return facets.hasGaps;
      default:
        return facets.all;
    }
  }

  /** A few book series by id with their members, for a page that draws their ladders outside the list. A magazine or a newspaper has no ladder. */
  async findLadderRows(params: {
    seriesIds: number[];
    userId: number;
    libraryIds: number[];
    contentFilters?: ContentFilterRules;
  }): Promise<SeriesLadderRow[]> {
    if (params.seriesIds.length === 0 || params.libraryIds.length === 0) return [];
    const issues = this.db
      .select({ one: sql`1` })
      .from(bookSeriesMemberships)
      .innerJoin(books, eq(books.id, bookSeriesMemberships.bookId))
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .where(and(eq(bookSeriesMemberships.seriesId, bookSeries.id), inPeriodicalLibrary()));
    const [rows, members] = await Promise.all([
      this.db
        .select({ id: bookSeries.id, name: bookSeries.name, expectedBookCount: bookSeries.expectedBookCount })
        .from(bookSeries)
        .where(and(inArray(bookSeries.id, params.seriesIds), notExists(issues))),
      this.fetchSeriesMembers(params.seriesIds, params.libraryIds, params.userId, params.contentFilters),
    ]);
    return rows.flatMap((row) => {
      const held = members.get(row.id);
      return held ? [{ ...row, members: held.rows, membersTruncated: held.truncated }] : [];
    });
  }

  async countSeries(params: { libraryIds: number[]; contentFilters?: ContentFilterRules }): Promise<number> {
    if (params.libraryIds.length === 0) return 0;

    const filterClauses = params.contentFilters ? buildContentFilterClauses(params.contentFilters, this.db) : [];

    const [row] = await this.db
      .select({ total: sql<number>`count(distinct ${bookSeriesMemberships.seriesId})::int` })
      .from(bookSeriesMemberships)
      .innerJoin(books, eq(books.id, bookSeriesMemberships.bookId))
      .where(and(this.buildLibraryFilter(params.libraryIds), ...filterClauses));

    return Number(row?.total ?? 0);
  }

  async findDetail(params: {
    seriesId: number;
    userId: number;
    libraryIds: number[];
    contentFilters?: ContentFilterRules;
  }): Promise<SeriesDetailRow | null> {
    const libraryFilter = this.buildLibraryFilter(params.libraryIds);
    const filterClauses = params.contentFilters ? buildContentFilterClauses(params.contentFilters, this.db) : [];

    const rows = await this.db
      .select({
        id: bookSeries.id,
        name: bookSeries.name,
        expectedBookCount: bookSeries.expectedBookCount,
        bookCount: sql<number>`count(distinct ${books.id})::int`,
        workCount: sql<number>`count(distinct ${workKeySql(books.id)})::int`,
        readCount: sql<number>`count(distinct CASE WHEN ${userBookStatus.status} = 'read' THEN ${books.id} END)::int`,
        newspaper: sql<boolean>`coalesce(bool_or(${libraries.contentType} = 'newspapers'), false)`,
        onlyNewspaper: sql<boolean>`coalesce(bool_and(${libraries.contentType} = 'newspapers'), false)`,
      })
      .from(books)
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookSeries, eq(bookSeries.id, bookSeriesMemberships.seriesId))
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .leftJoin(userBookStatus, and(eq(userBookStatus.bookId, books.id), eq(userBookStatus.userId, params.userId)))
      .where(and(eq(bookSeries.id, params.seriesId), libraryFilter, ...filterClauses))
      .groupBy(bookSeries.id, bookSeries.name, bookSeries.expectedBookCount);

    if (rows.length === 0) return null;

    const row = rows[0];
    const newspaper = row.newspaper === true;

    const [authorsMap, memberRows] = await Promise.all([
      this.fetchAuthorsForSeries([params.seriesId], params.libraryIds, params.contentFilters),
      // The member rows feed volume counts and number gaps, which a paper of dated files has no use for.
      // A series that also lists books of another kind of library is still counted by them.
      row.onlyNewspaper === true
        ? null
        : this.db
            .select({
              seriesIndex: bookSeriesMemberships.seriesIndex,
              unit: bookSeriesMemberships.seriesUnit,
              volumeIndex: bookSeriesMemberships.seriesVolumeIndex,
              status: userBookStatus.status,
            })
            .from(books)
            .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
            .leftJoin(userBookStatus, and(eq(userBookStatus.bookId, books.id), eq(userBookStatus.userId, params.userId)))
            .where(and(eq(bookSeriesMemberships.seriesId, params.seriesId), libraryFilter, ...filterClauses)),
    ]);

    const indices = (memberRows ?? []).map((row) => row.seriesIndex).filter((index): index is string => index !== null);

    return {
      id: row.id,
      name: row.name,
      bookCount: row.bookCount,
      workCount: row.workCount,
      readCount: row.readCount,
      expectedBookCount: row.expectedBookCount ?? null,
      authors: authorsMap.get(params.seriesId) ?? [],
      indices,
      ...(memberRows ? { members: memberRows } : {}),
      ...(newspaper ? { newspaper: true } : {}),
    };
  }

  /** Whether some issue of the series sits in a newspaper library, whoever may see it: one row answers. */
  async hasNewspaperIssues(seriesId: number): Promise<boolean> {
    const rows = await this.db
      .select({ bookId: books.id })
      .from(bookSeriesMemberships)
      .innerJoin(books, eq(books.id, bookSeriesMemberships.bookId))
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .where(and(eq(bookSeriesMemberships.seriesId, seriesId), eq(libraries.contentType, 'newspapers')))
      .limit(1);
    return rows.length > 0;
  }

  /** Books the viewer can see: these libraries, under their content filters. */
  buildVisibleBooksWhere(libraryIds: number[], contentFilters?: ContentFilterRules): SQL {
    const filterClauses = contentFilters ? buildContentFilterClauses(contentFilters, this.db) : [];
    return and(this.buildLibraryFilter(libraryIds), ...filterClauses)!;
  }

  async findBookIds(params: SeriesBookListing & { page: number; size: number }): Promise<{ bookIds: number[]; total: number; bookTotal: number }> {
    const filterClauses = [
      ...(params.contentFilters ? buildContentFilterClauses(params.contentFilters, this.db) : []),
      ...this.issuePeriodClauses(params.issuePeriod),
    ];
    const orderBy = this.buildBookSortExpression(params.sort, params.order);
    if (params.collapseLinked) {
      return this.findBookIdsLinkCollapsed({ ...params, userId: params.collapseLinked.userId, filterClauses, orderBy });
    }
    const where = this.plainListingWhere(params, filterClauses);

    const [dataRows, [{ total }]] = await Promise.all([
      this.db
        .select({ id: books.id })
        .from(books)
        .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
        .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
        .where(where)
        .orderBy(...orderBy)
        .limit(params.size)
        .offset(params.page * params.size),
      this.db
        .select({ total: count() })
        .from(books)
        .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
        .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
        .where(where),
    ]);

    return { bookIds: dataRows.map((r) => r.id), total: Number(total), bookTotal: Number(total) };
  }

  /**
   * {@link findBookIds} with linked editions folded. Only editions in this series compete, and the
   * card keeps its representative's series position.
   */
  private async findBookIdsLinkCollapsed(params: {
    seriesId: number;
    page: number;
    size: number;
    libraryIds: number[];
    userId: number;
    filterClauses: SQL[];
    orderBy: SQL[];
    unitClass?: SeriesUnitClass;
  }): Promise<{ bookIds: number[]; total: number; bookTotal: number }> {
    const { visibleWhere, members } = this.linkCollapsedScope(params, params.userId, params.filterClauses);
    const [page, counts] = await Promise.all([
      this.db.execute<{ id: number }>(sql`
        WITH ${members}
        page AS (
          SELECT ${books.id} AS id
          FROM ${books}
          INNER JOIN ${bookSeriesMemberships} ON ${bookSeriesMemberships.bookId} = ${books.id} AND ${bookSeriesMemberships.seriesId} = ${params.seriesId}
          LEFT JOIN ${bookMetadata} ON ${bookMetadata.bookId} = ${books.id}
          WHERE ${visibleWhere} AND ${LINK_FOLDED_BY_PREFERENCE_SQL}
          ORDER BY ${sql.join(params.orderBy, sql`, `)}
          LIMIT ${params.size} OFFSET ${params.page * params.size}
        )
        SELECT id FROM page
      `),
      this.db.execute<{ book_total: string; folded_count: string }>(sql`
        WITH ${members}
        counted AS (
          SELECT count(*) AS book_total
          FROM ${books}
          LEFT JOIN ${bookMetadata} ON ${bookMetadata.bookId} = ${books.id}
          WHERE ${visibleWhere}
        )
        SELECT counted.book_total, ${LINK_FOLDED_COUNT_SQL} AS folded_count FROM counted
      `),
    ]);
    const bookTotal = Number(counts.rows[0]?.book_total ?? 0);
    const total = bookTotal - Number(counts.rows[0]?.folded_count ?? 0);
    return { bookIds: page.rows.map((row) => Number(row.id)), total, bookTotal };
  }

  /**
   * The year of every issue {@link findBookIds} lists, in its order across all pages: the issue's
   * own date, else the book's published year. Null when the listing holds more than `limit` books.
   */
  async findIssueYears(listing: SeriesBookListing, limit: number): Promise<(number | null)[] | null> {
    const filterClauses = listing.contentFilters ? buildContentFilterClauses(listing.contentFilters, this.db) : [];
    const orderBy = this.buildBookSortExpression(listing.sort, listing.order);
    const year = sql<number | null>`coalesce(extract(year from ${magazineMetadata.issueDate})::int, ${bookMetadata.publishedYear})`;
    let years: (number | null)[];
    if (listing.collapseLinked) {
      const { visibleWhere, members } = this.linkCollapsedScope(listing, listing.collapseLinked.userId, filterClauses);
      const result = await this.db.execute<{ year: number | null }>(sql`
        WITH ${members}
        listed AS (
          SELECT ${year} AS year
          FROM ${books}
          INNER JOIN ${bookSeriesMemberships} ON ${bookSeriesMemberships.bookId} = ${books.id} AND ${bookSeriesMemberships.seriesId} = ${listing.seriesId}
          LEFT JOIN ${bookMetadata} ON ${bookMetadata.bookId} = ${books.id}
          LEFT JOIN ${magazineMetadata} ON ${magazineMetadata.bookId} = ${books.id}
          WHERE ${visibleWhere} AND ${LINK_FOLDED_BY_PREFERENCE_SQL}
          ORDER BY ${sql.join(orderBy, sql`, `)}
          LIMIT ${limit + 1}
        )
        SELECT year FROM listed
      `);
      years = result.rows.map((row) => row.year);
    } else {
      const rows = await this.db
        .select({ year })
        .from(books)
        .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
        .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
        .leftJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
        .where(this.plainListingWhere(listing, filterClauses))
        .orderBy(...orderBy)
        .limit(limit + 1);
      years = rows.map((row) => row.year);
    }
    if (years.length > limit) return null;
    return years.map((value) => (value === null ? null : Number(value)));
  }

  /**
   * How many issues {@link findBookIds} lists in each month of the whole run, with those that name no
   * date. Grouped in SQL, so a daily of thirty years comes back as 360 rows, not 11,000.
   */
  async findIssueMonths(listing: SeriesBookListing): Promise<IssueMonths> {
    const filterClauses = listing.contentFilters ? buildContentFilterClauses(listing.contentFilters, this.db) : [];
    const year = sql<number | null>`extract(year from ${magazineMetadata.issueDate})::int`;
    const month = sql<number | null>`extract(month from ${magazineMetadata.issueDate})::int`;
    let rows: { year: number | null; month: number | null; count: number }[];
    if (listing.collapseLinked) {
      const { visibleWhere, members } = this.linkCollapsedScope(listing, listing.collapseLinked.userId, filterClauses);
      const result = await this.db.execute<{ year: number | null; month: number | null; count: number }>(sql`
        WITH ${members}
        listed AS (
          SELECT ${year} AS year, ${month} AS month
          FROM ${books}
          LEFT JOIN ${bookMetadata} ON ${bookMetadata.bookId} = ${books.id}
          LEFT JOIN ${magazineMetadata} ON ${magazineMetadata.bookId} = ${books.id}
          WHERE ${visibleWhere} AND ${LINK_FOLDED_BY_PREFERENCE_SQL}
        )
        SELECT year, month, count(*)::int AS count FROM listed GROUP BY year, month ORDER BY year, month
      `);
      rows = result.rows;
    } else {
      rows = await this.db
        .select({ year, month, count: sql<number>`count(*)::int` })
        .from(books)
        .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
        .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
        .leftJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
        .where(this.plainListingWhere(listing, filterClauses))
        .groupBy(year, month)
        .orderBy(year, month);
    }
    const months: IssueMonthCount[] = [];
    let undated = 0;
    for (const row of rows) {
      if (row.year === null || row.month === null) undated += Number(row.count);
      else months.push({ year: Number(row.year), month: Number(row.month), count: Number(row.count) });
    }
    return { months, undated };
  }

  /**
   * What the gap rules read about every regular issue of a magazine in the listing's libraries, or null
   * past `limit` of them. A supplement or special neither fills a gap nor makes one, so none is read:
   * a daily with a section a day is half the rows. Linked editions of one issue each come back; the
   * rules count an issue once.
   */
  async findIssueFacts(
    listing: Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'contentFilters'>,
    limit: number,
  ): Promise<(RunIssue & { inNewspaperLibrary?: boolean })[] | null> {
    const filterClauses = listing.contentFilters ? buildContentFilterClauses(listing.contentFilters, this.db) : [];
    const rows = await this.db
      .select({
        seriesIndex: bookSeriesMemberships.seriesIndex,
        issueDate: magazineMetadata.issueDate,
        precision: magazineMetadata.issueDatePrecision,
        issueNumber: magazineMetadata.issueNumber,
        issueVolume: magazineMetadata.issueVolume,
        kind: magazineMetadata.issueKind,
        label: magazineMetadata.issueLabel,
        issueEndDate: magazineMetadata.issueEndDate,
        issueNumberEnd: magazineMetadata.issueNumberEnd,
        inNewspaperLibrary: sql<boolean>`${libraries.contentType} = 'newspapers'`,
      })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .where(and(this.plainListingWhere(listing, filterClauses), eq(magazineMetadata.issueKind, 'regular')))
      .limit(limit + 1);
    return rows.length > limit ? null : rows;
  }

  /** Whether the listing's libraries hold an issue of the magazine of any kind, which `findIssueFacts` leaves unsaid when it reads none. */
  async listsAnyIssue(listing: Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'contentFilters'>): Promise<boolean> {
    const filterClauses = listing.contentFilters ? buildContentFilterClauses(listing.contentFilters, this.db) : [];
    const rows = await this.db
      .select({ id: books.id })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .where(this.plainListingWhere(listing, filterClauses))
      .limit(1);
    return rows.length > 0;
  }

  /** Every book of the listing with its library, in the listing's order, or null past `limit` of them. */
  async findBookIdList(
    listing: Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'contentFilters' | 'sort' | 'order'>,
    limit: number,
  ): Promise<{ id: number; libraryId: number }[] | null> {
    const filterClauses = listing.contentFilters ? buildContentFilterClauses(listing.contentFilters, this.db) : [];
    const rows = await this.db
      .select({ id: books.id, libraryId: books.libraryId })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .where(this.plainListingWhere(listing, filterClauses))
      .orderBy(...this.buildBookSortExpression(listing.sort, listing.order))
      .limit(limit + 1);
    return rows.length > limit ? null : rows;
  }

  /**
   * The issues of a magazine in the listing's libraries that name no date, in the magazine's order,
   * or null past `limit` of them.
   */
  async findUndatedIssueIds(listing: Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'contentFilters'>, limit: number): Promise<number[] | null> {
    const filterClauses = listing.contentFilters ? buildContentFilterClauses(listing.contentFilters, this.db) : [];
    const rows = await this.db
      .select({ id: books.id })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .where(and(this.plainListingWhere(listing, filterClauses), isNull(magazineMetadata.issueDate)))
      .orderBy(...this.buildBookSortExpression('seriesIndex', 'asc'))
      .limit(limit + 1);
    return rows.length > limit ? null : rows.map((row) => row.id);
  }

  /**
   * The listing's undated issues that were read from newspaper files with a run of six digits in their
   * path, with those paths below the library folder. Null past `limit` of them.
   */
  async findUndatedSixDigitFiles(
    listing: Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'contentFilters'>,
    limit: number,
  ): Promise<{ bookId: number; relativePath: string }[] | null> {
    const filterClauses = listing.contentFilters ? buildContentFilterClauses(listing.contentFilters, this.db) : [];
    const rows = await this.db
      .select({ bookId: books.id, relativePath: bookFiles.relPath })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .innerJoin(bookFiles, eq(bookFiles.id, books.primaryFileId))
      .where(
        and(
          this.plainListingWhere(listing, filterClauses),
          isNull(magazineMetadata.issueDate),
          ne(magazineMetadata.source, 'manual'),
          eq(libraries.contentType, 'newspapers'),
          namedBySixDigits(bookFiles.relPath),
        ),
      )
      .orderBy(asc(books.id))
      .limit(limit + 1);
    return rows.length > limit ? null : rows.map((row) => ({ bookId: row.bookId, relativePath: row.relativePath! }));
  }

  /** Whether the listing's libraries hold any book of the series. */
  async hasBooks(listing: Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'contentFilters'>): Promise<boolean> {
    const filterClauses = listing.contentFilters ? buildContentFilterClauses(listing.contentFilters, this.db) : [];
    const rows = await this.db
      .select({ id: books.id })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .where(this.plainListingWhere(listing, filterClauses))
      .limit(1);
    return rows.length > 0;
  }

  /** Narrows a listing to one month of issues, or to those without a date. Reads only `books.id`, so it fits every listing shape. */
  private issuePeriodClauses(period: IssuePeriod | undefined): SQL[] {
    if (!period) return [];
    const hasIssueDate = (condition: SQL) =>
      sql`EXISTS (SELECT 1 FROM ${magazineMetadata} WHERE ${magazineMetadata.bookId} = ${books.id} AND ${condition})`;
    const month = issuePeriodMonth(period);
    if (!month) return [sql`NOT ${hasIssueDate(isNotNull(magazineMetadata.issueDate))}`];
    const start = `${issuePeriodOf(month.year, month.month)}-01`;
    return [
      hasIssueDate(sql`${magazineMetadata.issueDate} >= ${start}::date AND ${magazineMetadata.issueDate} < (${start}::date + interval '1 month')`),
    ];
  }

  private plainListingWhere(listing: Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'unitClass'>, filterClauses: SQL[]): SQL {
    const unitFilter = listing.unitClass ? seriesUnitClassFilter(bookSeriesMemberships.seriesUnit, listing.unitClass) : undefined;
    return and(eq(bookSeriesMemberships.seriesId, listing.seriesId), unitFilter, this.buildLibraryFilter(listing.libraryIds), ...filterClauses)!;
  }

  /**
   * Membership moves into an `IN` subquery so the same predicate can feed `linkMembersCte`, which
   * reads only books and their metadata.
   */
  private linkCollapsedScope(
    listing: Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'unitClass'>,
    userId: number,
    filterClauses: SQL[],
  ): { visibleWhere: SQL; members: SQL } {
    const unitFilter = listing.unitClass ? sql` AND ${seriesUnitClassFilter(sql.raw('bsm.series_unit'), listing.unitClass)}` : sql``;
    const inSeries = sql`${books.id} IN (SELECT bsm.book_id FROM book_series_memberships bsm WHERE bsm.series_id = ${listing.seriesId}${unitFilter})`;
    const visibleWhere = and(inSeries, this.buildLibraryFilter(listing.libraryIds), ...filterClauses)!;
    return { visibleWhere, members: linkMembersCte(visibleWhere, userId) };
  }

  /** Works behind each series' books: linked editions count once. One grouped query for the page. */
  private async fetchWorkCounts(seriesIds: number[], libraryIds: number[], contentFilters?: ContentFilterRules): Promise<Map<number, number>> {
    if (seriesIds.length === 0) return new Map();
    const filterClauses = contentFilters ? buildContentFilterClauses(contentFilters, this.db) : [];
    const rows = await this.db
      .select({
        seriesId: bookSeriesMemberships.seriesId,
        workCount: sql<number>`count(distinct ${workKeySql(books.id)})::int`,
      })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .where(and(inArray(bookSeriesMemberships.seriesId, seriesIds), this.buildLibraryFilter(libraryIds), ...filterClauses))
      .groupBy(bookSeriesMemberships.seriesId);
    return new Map(rows.map((row) => [row.seriesId, Number(row.workCount)]));
  }

  /**
   * The next book of the series this user can open right now, resolved down to one file.
   * Books with no readable file of the requested formats are skipped rather than dead-ended on.
   */
  async findNextReadableBook(params: {
    seriesId: number;
    bookId: number;
    libraryIds: number[];
    formats: string[];
    contentFilters?: ContentFilterRules;
  }): Promise<SeriesNextBookRow | null> {
    if (params.formats.length === 0) return null;

    const libraryFilter = this.buildLibraryFilter(params.libraryIds);

    const [current] = await this.db
      .select({
        seriesIndex: bookSeriesMemberships.seriesIndex,
        unit: bookSeriesMemberships.seriesUnit,
        volumeIndex: bookSeriesMemberships.seriesVolumeIndex,
        sameDayKey: sameDayIssueKey(),
      })
      .from(bookSeriesMemberships)
      .innerJoin(books, eq(books.id, bookSeriesMemberships.bookId))
      .leftJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .where(and(eq(bookSeriesMemberships.seriesId, params.seriesId), eq(bookSeriesMemberships.bookId, params.bookId), libraryFilter))
      .limit(1);

    if (!current) return null;

    // Books that share an index follow each other by id. A newspaper's files of one day follow each
    // other as the listing has them (see `sameDayIssueOrderBy`): the paper, its editions, its supplements.
    const sameDayKey = sameDayIssueKey();
    const laterAtSameIndex =
      current.sameDayKey === null
        ? or(isNotNull(sameDayKey), gt(books.id, params.bookId))!
        : or(sql`${sameDayKey} > ${current.sameDayKey}`, and(sql`${sameDayKey} = ${current.sameDayKey}`, gt(books.id, params.bookId)))!;
    // Mirrors the ascending series order, where unindexed books sort after every indexed one:
    // an indexed book can be followed by an unindexed one, an unindexed one only by another.
    const laterInRun =
      current.seriesIndex === null
        ? and(isNull(bookSeriesMemberships.seriesIndex), gt(books.id, params.bookId))!
        : or(
            compareSeriesIndexSql(bookSeriesMemberships.seriesIndex, '>', current.seriesIndex),
            and(compareSeriesIndexSql(bookSeriesMemberships.seriesIndex, '>=', current.seriesIndex), laterAtSameIndex),
            isNull(bookSeriesMemberships.seriesIndex),
          )!;
    // Runs read in order, so the last issue of v2 leads to the first of v3.
    const currentRun = seriesRunOf(current.unit, current.volumeIndex);
    const afterCurrent = or(
      compareSeriesVolumeSql(bookSeriesMemberships.seriesVolumeIndex, '>', currentRun),
      and(compareSeriesVolumeSql(bookSeriesMemberships.seriesVolumeIndex, '=', currentRun), laterInRun),
    )!;

    // A volume leads to the next volume and a chapter to the next chapter, never across (v1 to c1).
    const sameClass = seriesUnitClassFilter(bookSeriesMemberships.seriesUnit, seriesUnitClass(current.unit));
    // Unplaced books close the series, so every line ends in them and they lead only to each other.
    const follows = isUnplacedInSeries(current)
      ? and(unplacedInSeries, gt(books.id, params.bookId))!
      : or(unplacedInSeries, and(sameClass, afterCurrent))!;
    const filterClauses = params.contentFilters ? buildContentFilterClauses(params.contentFilters, this.db) : [];

    const [row] = await this.db
      .select({
        bookId: books.id,
        title: bookMetadata.title,
        seriesIndex: bookSeriesMemberships.seriesIndex,
        seriesUnit: bookSeriesMemberships.seriesUnit,
        seriesVolumeIndex: bookSeriesMemberships.seriesVolumeIndex,
        fileId: bookFiles.id,
        format: bookFiles.format,
        issueLabel: magazineMetadata.issueLabel,
      })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .leftJoin(magazineMetadata, eq(magazineMetadata.bookId, books.id))
      .innerJoin(
        bookFiles,
        and(eq(bookFiles.bookId, books.id), eq(bookFiles.role, 'content'), inArray(sql`lower(${bookFiles.format})`, params.formats))!,
      )
      .where(and(eq(bookSeriesMemberships.seriesId, params.seriesId), eq(books.status, 'present'), libraryFilter, follows, ...filterClauses))
      .orderBy(
        ...seriesIndexOrderBy(bookSeriesMemberships.seriesIndex, bookSeriesMemberships.seriesUnit, bookSeriesMemberships.seriesVolumeIndex, 'ASC'),
        ...sameDayIssueOrderByJoined(),
        asc(books.id),
        sql`(${bookFiles.id} = ${books.primaryFileId}) DESC`,
        sql`${bookFiles.sortOrder} ASC NULLS LAST`,
        asc(bookFiles.id),
      )
      .limit(1);

    return row ?? null;
  }

  private async fetchAuthorsForSeries(
    seriesIds: number[],
    libraryIds: number[],
    contentFilters?: ContentFilterRules,
  ): Promise<Map<number, string[]>> {
    if (seriesIds.length === 0) return new Map();

    const filterClauses = contentFilters ? buildContentFilterClauses(contentFilters, this.db) : [];
    const rows = await this.db
      .select({
        seriesId: bookSeriesMemberships.seriesId,
        authorName: authors.name,
      })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookAuthors, eq(bookAuthors.bookId, books.id))
      .innerJoin(authors, eq(authors.id, bookAuthors.authorId))
      .where(and(inArray(bookSeriesMemberships.seriesId, seriesIds), this.buildLibraryFilter(libraryIds), ...filterClauses))
      .groupBy(bookSeriesMemberships.seriesId, authors.name);

    const result = new Map<number, string[]>();
    for (const row of rows) {
      if (row.seriesId == null) continue;
      const list = result.get(row.seriesId) ?? [];
      list.push(row.authorName);
      result.set(row.seriesId, list);
    }
    return result;
  }

  private async fetchCoverBookIds(seriesIds: number[], libraryIds: number[], contentFilters?: ContentFilterRules): Promise<Map<number, number[]>> {
    if (seriesIds.length === 0) return new Map();

    const filterClauses = contentFilters ? buildContentFilterClauses(contentFilters, this.db) : [];
    const orderInSeries = (direction: 'ASC' | 'DESC') =>
      sql.join(
        [
          ...seriesIndexOrderBy(
            bookSeriesMemberships.seriesIndex,
            bookSeriesMemberships.seriesUnit,
            bookSeriesMemberships.seriesVolumeIndex,
            direction,
          ),
          // Newest first is the order of a periodical's card, where the paper leads its day's files.
          ...(direction === 'DESC' ? sameDayIssueOrderBy() : []),
          sql`${books.addedAt} ${sql.raw(direction)}`,
        ],
        sql`, `,
      );
    // A magazine's or newspaper's card shows its newest issues; a series' shows its first books.
    const ranked = this.db
      .select({
        seriesId: bookSeriesMemberships.seriesId,
        bookId: books.id,
        rank: sql<number>`CASE WHEN ${inPeriodicalLibrary()}
          THEN row_number() OVER (PARTITION BY ${bookSeriesMemberships.seriesId} ORDER BY ${orderInSeries('DESC')})
          ELSE row_number() OVER (PARTITION BY ${bookSeriesMemberships.seriesId} ORDER BY ${orderInSeries('ASC')}) END`.as('rank'),
      })
      .from(books)
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(libraries, eq(libraries.id, books.libraryId))
      .where(
        and(
          inArray(bookSeriesMemberships.seriesId, seriesIds),
          this.buildLibraryFilter(libraryIds),
          ...filterClauses,
          isNotNull(bookMetadata.coverSource),
        ),
      )
      .as('ranked_covers');
    const rows = await this.db
      .select()
      .from(ranked)
      .where(sql`${ranked.rank} <= ${SERIES_COVER_ID_LIMIT}`)
      .orderBy(ranked.seriesId, ranked.rank);

    const result = new Map<number, number[]>();
    for (const row of rows) {
      if (row.seriesId == null) continue;
      const list = result.get(row.seriesId) ?? [];
      list.push(row.bookId);
      result.set(row.seriesId, list);
    }
    return result;
  }

  private buildCompletionHaving(
    status: string | undefined,
    bookCountExpr: SQL<number>,
    readCountExpr: SQL<number>,
    hasGapsExpr: SQL<boolean>,
  ): SQL | undefined {
    if (!status) return undefined;

    switch (status) {
      case 'not_started':
        return sql`${readCountExpr} = 0`;
      case 'in_progress':
        return sql`${readCountExpr} > 0 AND ${readCountExpr} < ${bookCountExpr}`;
      case 'complete':
        return sql`${readCountExpr} = ${bookCountExpr}`;
      case 'has_gaps':
        return sql`${hasGapsExpr}`;
      default:
        return undefined;
    }
  }

  /**
   * Every book of the listed series in one pass, ordered the way the series reads. The ladder,
   * the shelf covers' order, the up-next volume and the gap list are all derived from this, so
   * it is fetched once per page rather than once per row.
   */
  private async fetchSeriesMembers(
    seriesIds: number[],
    libraryIds: number[],
    userId: number,
    contentFilters?: ContentFilterRules,
  ): Promise<Map<number, { rows: SeriesMemberRow[]; truncated: boolean; libraryNames: string[] }>> {
    if (seriesIds.length === 0) return new Map();

    const filterClauses = contentFilters ? buildContentFilterClauses(contentFilters, this.db) : [];
    const orderInWindow = sql.join(
      [
        ...seriesIndexOrderBy(bookSeriesMemberships.seriesIndex, bookSeriesMemberships.seriesUnit, bookSeriesMemberships.seriesVolumeIndex, 'ASC'),
        sql`${books.addedAt} ASC`,
        sql`${books.id} ASC`,
      ],
      sql`, `,
    );

    const ranked = this.db
      .select({
        seriesId: bookSeriesMemberships.seriesId,
        bookId: books.id,
        seriesIndex: bookSeriesMemberships.seriesIndex,
        unit: bookSeriesMemberships.seriesUnit,
        volumeIndex: bookSeriesMemberships.seriesVolumeIndex,
        title: bookMetadata.title,
        status: userBookStatus.status,
        libraryName: libraries.name,
        rank: sql<number>`row_number() over (partition by ${bookSeriesMemberships.seriesId} order by ${orderInWindow})`.as('rank'),
      })
      .from(books)
      .innerJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .innerJoin(bookSeriesMemberships, eq(bookSeriesMemberships.bookId, books.id))
      .leftJoin(libraries, eq(libraries.id, books.libraryId))
      .leftJoin(userBookStatus, and(eq(userBookStatus.bookId, books.id), eq(userBookStatus.userId, userId)))
      .where(and(inArray(bookSeriesMemberships.seriesId, seriesIds), this.buildLibraryFilter(libraryIds), ...filterClauses))
      .as('ranked_members');

    const rows = await this.db
      .select()
      .from(ranked)
      .where(sql`${ranked.rank} <= ${SERIES_MEMBER_SCAN_LIMIT + 1}`)
      .orderBy(ranked.seriesId, ranked.rank);

    const result = new Map<number, { rows: SeriesMemberRow[]; truncated: boolean; libraryNames: string[] }>();
    for (const row of rows) {
      if (row.seriesId == null) continue;
      let entry = result.get(row.seriesId);
      if (!entry) {
        entry = { rows: [], truncated: false, libraryNames: [] };
        result.set(row.seriesId, entry);
      }
      if (entry.rows.length >= SERIES_MEMBER_SCAN_LIMIT) {
        entry.truncated = true;
        continue;
      }
      entry.rows.push({
        bookId: row.bookId,
        seriesIndex: row.seriesIndex,
        unit: row.unit ?? null,
        volumeIndex: row.volumeIndex ?? null,
        title: row.title,
        status: row.status,
      });
      if (row.libraryName && !entry.libraryNames.includes(row.libraryName)) entry.libraryNames.push(row.libraryName);
    }
    for (const entry of result.values()) entry.libraryNames.sort((a, b) => a.localeCompare(b));
    return result;
  }

  private buildSortExpression(
    sort: SeriesListSort,
    order: SortDirection,
    nameExpr: SQL<string>,
    bookCountExpr: SQL<number>,
    lastAddedExpr: SQL<string | null>,
    readProgressExpr: SQL<number>,
    query?: string,
  ): SQL[] {
    const dir = order === 'asc' ? asc : desc;
    const tiebreaker = asc(nameExpr);

    switch (sort) {
      case 'relevance': {
        if (!query) return [asc(nameExpr)];
        const authorScore = sql`COALESCE(max((
          SELECT max(${seriesSearchScore(authors.name, query, 800, 680, 520, 340)})
          FROM ${bookAuthors}
          INNER JOIN ${authors} ON ${authors.id} = ${bookAuthors.authorId}
          WHERE ${bookAuthors.bookId} = ${books.id}
        )), 0)`;
        const score = sql`GREATEST(${seriesSearchScore(bookSeries.name, query, 1000, 820, 620, 400)}, ${authorScore})`;
        return [dir(score), tiebreaker];
      }
      case 'bookCount':
        return [dir(bookCountExpr), tiebreaker];
      case 'lastAddedAt':
        return [dir(lastAddedExpr), tiebreaker];
      case 'readProgress':
        return [dir(readProgressExpr), tiebreaker];
      case 'name':
      default:
        return [dir(nameExpr)];
    }
  }

  private buildBookSortExpression(sort: SeriesBookSort, order: SortDirection): SQL[] {
    const dir = order === 'asc' ? asc : desc;

    switch (sort) {
      case 'title':
        return [dir(bookMetadata.title), asc(books.id)];
      case 'addedAt':
        return [dir(books.addedAt), asc(books.id)];
      case 'publishedDate':
        return [bookPublicationDateOrderBy(order === 'asc' ? 'ASC' : 'DESC'), asc(books.id)];
      case 'seriesIndex':
      default:
        return [
          ...seriesIndexOrderBy(
            bookSeriesMemberships.seriesIndex,
            bookSeriesMemberships.seriesUnit,
            bookSeriesMemberships.seriesVolumeIndex,
            order === 'asc' ? 'ASC' : 'DESC',
          ),
          ...sameDayIssueOrderBy(),
          asc(books.id),
        ];
    }
  }
}

function seriesSearchScore(
  value: typeof authors.name | typeof bookSeries.name,
  query: string,
  exact: number,
  prefix: number,
  contains: number,
  fuzzy: number,
): SQL {
  const normalizedValue = sql`lower(public.bookorbit_unaccent(COALESCE(${value}, '')))`;
  const normalizedQuery = sql`lower(public.bookorbit_unaccent(${query}))`;
  return sql`CASE
    WHEN ${normalizedValue} = ${normalizedQuery} THEN ${exact}
    WHEN ${normalizedValue} LIKE ${normalizedQuery} || '%' THEN ${prefix}
    WHEN ${normalizedValue} LIKE '%' || ${normalizedQuery} || '%' THEN ${contains}
    ELSE similarity(${normalizedValue}, ${normalizedQuery}) * ${fuzzy}
  END`;
}
