import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { MagazineMetadataRepository } from '../magazine/magazine-metadata.repository';

import type {
  BooksPage,
  IssueMonths,
  MagazineIssueGapsResponse,
  SeriesBookIdsResponse,
  SeriesBooksPage,
  SeriesDetail,
  SeriesNextBookResponse,
  SeriesPage,
  SeriesSummary,
  SeriesUnit,
  SeriesUnitCounts,
  SeriesVolumeSlot,
} from '@bookorbit/types';
import {
  NEWSPAPER_MONTH_PAGING_MIN_ISSUES,
  READER_OPENABLE_FORMATS,
  SERIES_COVER_PREVIEW_LIMIT,
  SERIES_GAP_PREVIEW_LIMIT,
  seriesRunOf,
  getOpenableFormatsForGroup,
  isOptInReaderFormat,
  isUnplacedInSeries,
  issueYearRuns,
  openingIssuePeriod,
  seriesUnitClass,
} from '@bookorbit/types';
import { MAX_OFFSET_ROWS, isOffsetWithinLimit } from '../../common/constants/pagination.constants';
import { withoutHiddenLibraries } from '../../common/library-visibility/library-visibility';
import type { RequestUser } from '../../common/types/request-user';
import { normalizeSeriesTotalBooks } from '../../common/utils/series-total-books.utils';
import { assembleBookCards } from '../book/utils/assemble-book-cards';
import { BookReadService } from '../book/book-read.service';
import { BookCoverStore, pickCoverVersions } from '../book-cover-store/book-cover-store.service';
import { LibraryService } from '../library/library.service';
import { FindNextSeriesBookDto } from './dto/find-next-series-book.dto';
import { possibleIssueGaps } from '../magazine/lib/magazine-issue-gaps';
import { possibleNewspaperIssueGaps } from '../magazine/lib/newspaper-issue-gaps';
import { ListSeriesBookIdsDto } from './dto/list-series-book-ids.dto';
import { ListSeriesBooksDto } from './dto/list-series-books.dto';
import { ListSeriesIssueGapsDto } from './dto/list-series-issue-gaps.dto';
import { ListSeriesDto } from './dto/list-series.dto';
import { SeriesRepository, type SeriesBookListing, type SeriesVolumeMember } from './series.repository';
import { computeSeriesClassGaps, computeSeriesGaps } from './utils/series-gaps.utils';
import { buildVolumeLadder, countSeriesVolumes } from './utils/series-ladder.utils';

/** Past this many issues the year bar and the possible gaps are left out rather than read a whole archive for them. */
const ISSUE_YEAR_LISTING_LIMIT = 20_000;

/** One series as its ladder: every position it should have, in reading order. */
export interface SeriesLadderEntry {
  seriesId: number;
  name: string;
  unit: SeriesUnit | null;
  slots: SeriesVolumeSlot[];
  /** The book being read, else the first unread. Null once everything owned is read. */
  nextBookId: number | null;
  ownedCount: number;
  finishedCount: number;
  missingCount: number;
}

@Injectable()
export class SeriesService {
  private readonly logger = new Logger(SeriesService.name);

  constructor(
    private readonly seriesRepo: SeriesRepository,
    private readonly bookReadService: BookReadService,
    private readonly libraryService: LibraryService,
    private readonly coverStore: BookCoverStore,
    @Optional() private readonly magazineMetadata?: MagazineMetadataRepository,
  ) {}

  private assertPaginationWindow(page: number, size: number): void {
    if (!isOffsetWithinLimit(page * size)) {
      throw new BadRequestException(`pagination window is too deep; page * size must be <= ${MAX_OFFSET_ROWS}`);
    }
  }

  async findAll(user: RequestUser, dto: ListSeriesDto): Promise<SeriesPage> {
    const page = dto.page ?? 0;
    const size = dto.size ?? 50;
    this.assertPaginationWindow(page, size);

    const libraryIds = await this.resolveSeriesPageLibraryIds(user, dto.libraryId);
    const result = await this.findPageForLibraries(user, libraryIds, { ...dto, page, size });
    if (result.items.length > 0) await this.attachCoverVersions(result.items);
    return result;
  }

  /**
   * The Series page's list, counts, gaps and ladders over libraries the caller has already narrowed
   * to ones this user may see, such as Library Stats over the reader's Statistics libraries. Rows
   * carry no cover versions.
   */
  async findPageForLibraries(user: RequestUser, libraryIds: number[], dto: Omit<ListSeriesDto, 'libraryId'>): Promise<SeriesPage> {
    const page = dto.page ?? 0;
    const size = dto.size ?? 50;
    if (libraryIds.length === 0) {
      return { items: [], total: 0, page, size, facets: { all: 0, notStarted: 0, inProgress: 0, complete: 0, hasGaps: 0 } };
    }

    const result = await this.seriesRepo.findPage({
      q: dto.q,
      page,
      size,
      sort: dto.sort ?? 'name',
      order: dto.order ?? 'asc',
      libraryIds,
      userId: user.id,
      completionStatus: dto.completionStatus,
      author: dto.author,
      contentFilters: user.isSuperuser ? undefined : user.contentFilters,
    });

    const magazineSeriesIds = (await this.magazineMetadata?.findMagazineSeriesIds(result.items.map((row) => row.id))) ?? new Set<number>();
    const items: SeriesSummary[] = result.items.map((row) => {
      const ladder = buildVolumeLadder({
        members: row.members,
        truncated: row.membersTruncated,
        bookCount: row.bookCount,
        expectedBookCount: row.expectedBookCount,
      });
      const counts = ladder.counts ?? { ownedVolumeCount: row.bookCount, readVolumeCount: row.readCount, readingVolumeCount: row.readingCount };

      return {
        id: row.id,
        name: row.name,
        bookCount: row.bookCount,
        workCount: row.workCount,
        readCount: row.readCount,
        readingCount: row.readingCount,
        authors: row.authors,
        coverBookIds: row.coverBookIds,
        lastAddedAt: row.lastAddedAt ?? null,
        libraryNames: row.libraryNames,
        expectedBookCount: normalizeSeriesTotalBooks(row.expectedBookCount) ?? null,
        ownedVolumeCount: counts.ownedVolumeCount,
        readVolumeCount: counts.readVolumeCount,
        readingVolumeCount: counts.readingVolumeCount,
        volumes: ladder.volumes,
        volumesTruncated: ladder.truncated,
        gaps: magazineSeriesIds.has(row.id) ? [] : ladder.gaps.slice(0, SERIES_GAP_PREVIEW_LIMIT),
        gapCount: magazineSeriesIds.has(row.id) ? 0 : ladder.gaps.length,
        nextBookId: ladder.next?.bookId ?? null,
        nextIndex: ladder.next?.index ?? null,
        nextTitle: ladder.next?.title ?? null,
        nextUnit: ladder.next?.unit ?? null,
        nextVolumeIndex: ladder.next?.volumeIndex ?? null,
        ...countUnits({
          bookCount: row.bookCount,
          chapter: row.chapterCount,
          issue: row.issueCount,
          unplaced: row.unplacedCount,
          chapterRead: row.chapterReadCount,
          unplacedRead: row.unplacedReadCount,
        }),
        chapterGaps: ladder.chapterGaps.slice(0, SERIES_GAP_PREVIEW_LIMIT),
        chapterGapCount: ladder.chapterGaps.length,
        chapterGapPositions: ladder.chapterGapPositions.slice(0, SERIES_GAP_PREVIEW_LIMIT),
        chapterGapPositionCount: ladder.chapterGapPositions.length,
        ...(magazineSeriesIds.has(row.id) ? { isMagazine: true } : {}),
      };
    });

    return { items, total: result.total, facets: result.facets, page: result.page, size: result.size };
  }

  /**
   * A card requests its covers by version, as a book card does, so a cover that changed is a new URL
   * to every cache. Without it the request is the bare path, which a client that missed the change
   * keeps answering with the old image. One lookup serves the whole page, whatever its size.
   */
  private async attachCoverVersions(items: SeriesSummary[]): Promise<void> {
    const previewIdsByItem = items.map((item) => [
      ...new Set([
        ...item.volumes.flatMap((slot) => (slot.bookId === null ? [] : [slot.bookId])).slice(0, SERIES_COVER_PREVIEW_LIMIT),
        ...item.coverBookIds.slice(0, SERIES_COVER_PREVIEW_LIMIT),
      ]),
    ]);
    const versions = await this.coverStore.versionsFor(previewIdsByItem.flat());

    items.forEach((item, index) => {
      item.coverVersionByBookId = pickCoverVersions(previewIdsByItem[index]!, versions);
    });
  }

  /**
   * The whole ladder of a few series, in the order asked for, over libraries the caller has already
   * narrowed to ones this user may see. `slotLimit` bounds each one.
   */
  async findLadders(user: RequestUser, libraryIds: number[], seriesIds: number[], slotLimit: number): Promise<SeriesLadderEntry[]> {
    const rows = await this.seriesRepo.findLadderRows({
      seriesIds,
      userId: user.id,
      libraryIds,
      contentFilters: user.isSuperuser ? undefined : user.contentFilters,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return seriesIds.flatMap((seriesId) => {
      const row = byId.get(seriesId);
      if (!row) return [];
      const ladder = buildVolumeLadder({
        members: row.members,
        truncated: row.membersTruncated,
        bookCount: row.members.length,
        expectedBookCount: row.expectedBookCount,
        slotLimit,
      });
      const onLadder = new Set(ladder.volumes.map((slot) => slot.bookId));
      return [
        {
          seriesId,
          name: row.name,
          unit: row.members.find((member) => onLadder.has(member.bookId))?.unit ?? null,
          slots: ladder.volumes,
          nextBookId: ladder.next?.bookId ?? null,
          ownedCount: ladder.counts?.ownedVolumeCount ?? row.members.length,
          finishedCount: ladder.counts?.readVolumeCount ?? 0,
          missingCount: ladder.volumes.filter((slot) => slot.status === 'missing').length,
        },
      ];
    });
  }

  /** Total series the user can browse; matches the unfiltered total of {@link findAll}. */
  async countAll(user: RequestUser): Promise<number> {
    const libraryIds = withoutHiddenLibraries(await this.libraryService.findAccessibleLibraryIds(user), user, 'series');
    if (libraryIds.length === 0) return 0;
    return this.seriesRepo.countSeries({ libraryIds, contentFilters: user.isSuperuser ? undefined : user.contentFilters });
  }

  async findBooks(user: RequestUser, seriesId: number, dto: ListSeriesBooksDto): Promise<SeriesBooksPage> {
    const page = dto.page ?? 0;
    const size = dto.size ?? 50;
    this.assertPaginationWindow(page, size);

    const opensPage = dto.withIssueMonths === true && page === 0 && !dto.issuePeriod;
    const [accessibleLibraryIds, magazineSeriesIds, maybeNewspaper] = await Promise.all([
      this.resolveLibraryIds(user, dto.libraryId),
      this.magazineMetadata?.findMagazineSeriesIds([seriesId]),
      opensPage ? this.seriesRepo.hasNewspaperIssues(seriesId) : false,
    ]);
    if (accessibleLibraryIds.length === 0) {
      throw new NotFoundException('Series not found');
    }
    const isMagazine = magazineSeriesIds?.has(seriesId) ?? false;
    // A long newspaper opens on one month, so its months are read first and its issues listed once.
    const monthsFirst = isMagazine && maybeNewspaper;
    const sort = dto.sort ?? 'seriesIndex';
    // A magazine opens on its newest issue, so a client that names no direction gets the right first page.
    const order = dto.order ?? (isMagazine && sort === 'seriesIndex' ? 'desc' : 'asc');

    const listingOf = (libraryIds: number[], issuePeriod = dto.issuePeriod): SeriesBookListing => ({
      seriesId,
      sort,
      order,
      libraryIds,
      contentFilters: user.isSuperuser ? undefined : user.contentFilters,
      ...(dto.collapseLinked === true ? { collapseLinked: { userId: user.id } } : {}),
      ...(dto.unit ? { unitClass: dto.unit } : {}),
      ...(issuePeriod ? { issuePeriod } : {}),
    });
    const load = (libraryIds: number[]) =>
      Promise.all([
        this.seriesRepo.findDetail({
          seriesId,
          userId: user.id,
          libraryIds,
          contentFilters: user.isSuperuser ? undefined : user.contentFilters,
        }),
        monthsFirst ? null : this.seriesRepo.findBookIds({ ...listingOf(libraryIds), page, size }),
        monthsFirst ? this.seriesRepo.findIssueMonths(listingOf(libraryIds)) : null,
      ]);

    const shownLibraryIds = dto.libraryId ? accessibleLibraryIds : withoutHiddenLibraries(accessibleLibraryIds, user, 'series');
    const narrowed = shownLibraryIds.length > 0 && shownLibraryIds.length < accessibleLibraryIds.length;
    let listedLibraryIds = narrowed ? shownLibraryIds : accessibleLibraryIds;
    let [detail, listed, monthsRead] = await load(listedLibraryIds);
    // A series kept entirely in hidden libraries still opens, from a book's page, with all its books.
    if (!detail && narrowed) {
      listedLibraryIds = accessibleLibraryIds;
      [detail, listed, monthsRead] = await load(listedLibraryIds);
    }

    if (!detail) {
      if (dto.libraryId) {
        const allLibraryIds = await this.resolveLibraryIds(user);
        const existsInAnyLibrary = await this.seriesRepo.findDetail({
          seriesId,
          userId: user.id,
          libraryIds: allLibraryIds,
          contentFilters: user.isSuperuser ? undefined : user.contentFilters,
        });
        if (existsInAnyLibrary) {
          const emptyInfo: SeriesDetail = {
            id: existsInAnyLibrary.id,
            name: existsInAnyLibrary.name,
            bookCount: 0,
            workCount: 0,
            readCount: 0,
            ownedVolumeCount: 0,
            readVolumeCount: 0,
            authors: existsInAnyLibrary.authors,
            possibleGaps: [],
            expectedBookCount: existsInAnyLibrary.expectedBookCount ?? null,
            unitCounts: { volume: 0, chapter: 0, issue: 0 },
            chapterGaps: [],
            chapterGapPositions: [],
            chapterReadCount: 0,
          };
          return { items: [], total: 0, page, size, seriesInfo: emptyInfo };
        }
      }
      throw new NotFoundException('Series not found');
    }

    // A long newspaper lists one month at a time: the month the request names, else the one the title opens on.
    let issueMonths: IssueMonths | null = null;
    let issuePeriod = dto.issuePeriod ?? null;
    if (dto.withIssueMonths === true && isMagazine && detail.newspaper === true && page === 0) {
      const months = monthsRead ?? (await this.seriesRepo.findIssueMonths(listingOf(listedLibraryIds)));
      const issueCount = months.undated + months.months.reduce((sum, month) => sum + month.count, 0);
      if (issueCount > NEWSPAPER_MONTH_PAGING_MIN_ISSUES) {
        issueMonths = months;
        issuePeriod ??= openingIssuePeriod(months, order);
      }
    }
    // What was listed beside the detail stands unless the page turned out to open on a month.
    const bookPage =
      listed && issuePeriod === (dto.issuePeriod ?? null)
        ? listed
        : await this.seriesRepo.findBookIds({ ...listingOf(listedLibraryIds, issuePeriod ?? undefined), page, size });

    const members = detail.members ?? [];
    // A series with nothing classified keeps exactly the gaps it always had.
    const {
      gaps: possibleGaps,
      chapterGaps,
      chapterGapPositions,
    } = members.some((member) => seriesUnitClass(member.unit) === 'chapter')
      ? computeSeriesClassGaps(members, detail.expectedBookCount)
      : { gaps: computeSeriesGaps(detail.indices, detail.bookCount, detail.expectedBookCount), chapterGaps: [], chapterGapPositions: [] };
    const volumeCounts = detail.members
      ? countSeriesVolumes({ members: detail.members, bookCount: detail.bookCount, expectedBookCount: detail.expectedBookCount })
      : { ownedVolumeCount: detail.bookCount, readVolumeCount: detail.readCount };

    let items: BooksPage['items'] = [];
    if (bookPage.bookIds.length > 0) {
      const cardData = await this.bookReadService.findCardsByBookIds(bookPage.bookIds, user.id);
      const cards = assembleBookCards(
        cardData.rows,
        cardData.authorRows,
        cardData.fileRows,
        cardData.genreRows,
        cardData.progressRows,
        cardData.statusRows,
        cardData.narratorRows,
        cardData.tagRows,
        cardData.seriesMembershipRows,
      );
      await this.coverStore.enrichCardFaces(cards);
      await this.magazineMetadata?.attachToCards(cards);
      await this.bookReadService.attachCardGuides(cards);
      if (dto.collapseLinked === true) {
        const visibleLibraryIds = await this.resolveLibraryIds(user);
        await this.bookReadService.attachCardLinks(
          cards,
          this.seriesRepo.buildVisibleBooksWhere(visibleLibraryIds, user.isSuperuser ? undefined : user.contentFilters),
        );
      }
      const orderMap = new Map(bookPage.bookIds.map((id, i) => [id, i]));
      items = cards
        .map((card) => {
          const contextualSeries = (card.seriesMemberships ?? []).find((membership) => membership.seriesId === seriesId);
          return contextualSeries
            ? {
                ...card,
                seriesId: contextualSeries.seriesId,
                seriesName: contextualSeries.seriesName,
                seriesIndex: contextualSeries.seriesIndex,
                seriesUnit: contextualSeries.unit ?? null,
                seriesVolumeIndex: seriesRunOf(contextualSeries.unit, contextualSeries.volumeIndex),
              }
            : card;
        })
        .sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));
    }

    // The year runs cover a whole listing; one month of a run has no use for them.
    const issueYears =
      dto.withIssueYears === true && isMagazine && page === 0 && sort === 'seriesIndex' && issuePeriod === null
        ? await this.seriesRepo.findIssueYears(listingOf(listedLibraryIds), ISSUE_YEAR_LISTING_LIMIT)
        : null;
    const seriesInfo: SeriesDetail = {
      id: detail.id,
      name: detail.name,
      bookCount: detail.bookCount,
      workCount: detail.workCount,
      readCount: detail.readCount,
      ownedVolumeCount: volumeCounts.ownedVolumeCount,
      readVolumeCount: volumeCounts.readVolumeCount,
      authors: detail.authors,
      possibleGaps: isMagazine ? [] : possibleGaps,
      ...(isMagazine ? { isMagazine } : {}),
      ...(isMagazine && detail.newspaper === true ? { isNewspaper: true } : {}),
      expectedBookCount: detail.expectedBookCount ?? null,
      ...countMemberUnits(detail.bookCount, members),
      chapterGaps,
      chapterGapPositions,
    };

    return {
      items,
      total: bookPage.total,
      ...(dto.collapseLinked === true ? { bookTotal: bookPage.bookTotal, workTotal: bookPage.total } : {}),
      page,
      size,
      order,
      seriesInfo,
      ...(issueYears ? { issueYears: issueYearRuns(issueYears) } : {}),
      ...(issueMonths ? { issueMonths } : {}),
      ...(issuePeriod ? { issuePeriod } : {}),
    };
  }

  /**
   * Backs the reader's end-of-book handoff. A neighbour the user cannot see, a book with no
   * readable file, and a book outside any series all resolve to null rather than an error, so
   * the reader can ask about every book it opens.
   */
  async findNextBook(user: RequestUser, seriesId: number, bookId: number, dto: FindNextSeriesBookDto): Promise<SeriesNextBookResponse> {
    const libraryIds = await this.resolveLibraryIds(user);
    if (libraryIds.length === 0) return { next: null };

    const row = await this.seriesRepo.findNextReadableBook({
      seriesId,
      bookId,
      libraryIds,
      formats: (dto.formatGroup ? getOpenableFormatsForGroup(dto.formatGroup) : [...READER_OPENABLE_FORMATS]).filter(
        (format) => dto.includeDjvu === true || !isOptInReaderFormat(format),
      ),
      contentFilters: user.isSuperuser ? undefined : user.contentFilters,
    });

    if (!row?.format) return { next: null };

    return {
      next: {
        bookId: row.bookId,
        fileId: row.fileId,
        format: row.format,
        title: row.title,
        seriesIndex: row.seriesIndex,
        seriesUnit: row.seriesUnit ?? null,
        seriesVolumeIndex: seriesRunOf(row.seriesUnit, row.seriesVolumeIndex),
        issueLabel: row.issueLabel ?? null,
      },
    };
  }

  /** A library filter wins; otherwise the Series page reads every visible library not hidden from it. */
  private async resolveSeriesPageLibraryIds(user: RequestUser, scopedLibraryId?: number): Promise<number[]> {
    const libraryIds = await this.resolveLibraryIds(user, scopedLibraryId);
    return scopedLibraryId ? libraryIds : withoutHiddenLibraries(libraryIds, user, 'series');
  }

  /**
   * Issues a magazine may be missing, worked out from the issues this user can see in the libraries
   * its page lists (see `possibleIssueGaps`). Asked for only while the page shows them, since it
   * reads every regular issue of the run; null for a series that is not a magazine or has too many.
   */
  async findIssueGaps(user: RequestUser, seriesId: number, dto: ListSeriesIssueGapsDto): Promise<MagazineIssueGapsResponse> {
    const [accessibleLibraryIds, magazineSeriesIds] = await Promise.all([
      this.resolveLibraryIds(user, dto.libraryId),
      this.magazineMetadata?.findMagazineSeriesIds([seriesId]),
    ]);
    if (accessibleLibraryIds.length === 0) throw new NotFoundException('Series not found');
    if (!magazineSeriesIds?.has(seriesId)) return { issueGaps: null };

    const contentFilters = user.isSuperuser ? undefined : user.contentFilters;
    const shownLibraryIds = dto.libraryId ? accessibleLibraryIds : withoutHiddenLibraries(accessibleLibraryIds, user, 'series');
    const narrowed = shownLibraryIds.length > 0 && shownLibraryIds.length < accessibleLibraryIds.length;
    const shown = { seriesId, libraryIds: narrowed ? shownLibraryIds : accessibleLibraryIds, contentFilters };
    let issues = await this.seriesRepo.findIssueFacts(shown, ISSUE_YEAR_LISTING_LIMIT);
    // Like the listing: a magazine kept entirely in hidden libraries still opens with all its issues.
    if (narrowed && issues?.length === 0 && !(await this.seriesRepo.listsAnyIssue(shown))) {
      issues = await this.seriesRepo.findIssueFacts({ seriesId, libraryIds: accessibleLibraryIds, contentFilters }, ISSUE_YEAR_LISTING_LIMIT);
    }
    if (!issues) return { issueGaps: null };
    // A daily skips fixed weekdays, which the magazine rules would name as missing.
    const isNewspaper = issues.some((issue) => issue.inNewspaperLibrary === true);
    return { issueGaps: isNewspaper ? possibleNewspaperIssueGaps(issues) : possibleIssueGaps(issues) };
  }

  /**
   * Every book of a series this user can see in the libraries its page lists, by id and in the page's
   * order. A newspaper's page holds one month, so what acts on the whole title asks here; null past
   * the most issues a listing gives whole.
   */
  async findBookIdList(user: RequestUser, seriesId: number, dto: ListSeriesBookIdsDto): Promise<SeriesBookIdsResponse> {
    const [accessibleLibraryIds, magazineSeriesIds] = await Promise.all([
      this.resolveLibraryIds(user, dto.libraryId),
      this.magazineMetadata?.findMagazineSeriesIds([seriesId]),
    ]);
    if (accessibleLibraryIds.length === 0) throw new NotFoundException('Series not found');

    const sort = dto.sort ?? 'seriesIndex';
    const order = dto.order ?? (magazineSeriesIds?.has(seriesId) && sort === 'seriesIndex' ? 'desc' : 'asc');
    const contentFilters = user.isSuperuser ? undefined : user.contentFilters;
    const shownLibraryIds = dto.libraryId ? accessibleLibraryIds : withoutHiddenLibraries(accessibleLibraryIds, user, 'series');
    // Like the listing: a series kept entirely in hidden libraries still opens with all its books.
    const narrowed =
      shownLibraryIds.length > 0 &&
      shownLibraryIds.length < accessibleLibraryIds.length &&
      (await this.seriesRepo.hasBooks({ seriesId, libraryIds: shownLibraryIds, contentFilters }));
    const rows = await this.seriesRepo.findBookIdList(
      { seriesId, libraryIds: narrowed ? shownLibraryIds : accessibleLibraryIds, contentFilters, sort, order },
      ISSUE_YEAR_LISTING_LIMIT,
    );
    return rows ? { bookIds: rows.map((row) => row.id), libraryIds: rows.map((row) => row.libraryId) } : { bookIds: null, libraryIds: [] };
  }

  /**
   * The undated issues of a magazine this user can see in the libraries its page lists, in the
   * magazine's order: what reading their covers would fill. Null for a series that is not a
   * magazine or has too many issues to list.
   */
  async findUndatedIssueIds(user: RequestUser, seriesId: number, libraryId?: number): Promise<number[] | null> {
    const listing = await this.issueListing(user, seriesId, libraryId);
    return listing && this.seriesRepo.findUndatedIssueIds(listing, ISSUE_YEAR_LISTING_LIMIT);
  }

  /**
   * A newspaper's undated files, among those `findUndatedIssueIds` gives, whose paths hold a run of six
   * digits: names that may read as a day once someone says where the year sits. Null like it.
   */
  async findUndatedSixDigitFiles(
    user: RequestUser,
    seriesId: number,
    libraryId?: number,
  ): Promise<{ bookId: number; relativePath: string }[] | null> {
    const listing = await this.issueListing(user, seriesId, libraryId);
    return listing && this.seriesRepo.findUndatedSixDigitFiles(listing, ISSUE_YEAR_LISTING_LIMIT);
  }

  /** Whether this user can see an issue of a magazine in the libraries its page lists. False for a series that is not a magazine. */
  async seesMagazineIssues(user: RequestUser, seriesId: number, libraryId?: number): Promise<boolean> {
    const listing = await this.issueListing(user, seriesId, libraryId);
    return listing !== null && (await this.seriesRepo.listsAnyIssue(listing));
  }

  /** The libraries a magazine's page lists for this user, or null for a series that is not a magazine. */
  private async issueListing(
    user: RequestUser,
    seriesId: number,
    libraryId?: number,
  ): Promise<Pick<SeriesBookListing, 'seriesId' | 'libraryIds' | 'contentFilters'> | null> {
    const [accessibleLibraryIds, magazineSeriesIds] = await Promise.all([
      this.resolveLibraryIds(user, libraryId),
      this.magazineMetadata?.findMagazineSeriesIds([seriesId]),
    ]);
    if (accessibleLibraryIds.length === 0) throw new NotFoundException('Series not found');
    if (!magazineSeriesIds?.has(seriesId)) return null;

    const contentFilters = user.isSuperuser ? undefined : user.contentFilters;
    const shownLibraryIds = libraryId ? accessibleLibraryIds : withoutHiddenLibraries(accessibleLibraryIds, user, 'series');
    // Like the listing: a magazine kept entirely in hidden libraries still opens with all its issues.
    const narrowed =
      shownLibraryIds.length > 0 &&
      shownLibraryIds.length < accessibleLibraryIds.length &&
      (await this.seriesRepo.hasBooks({ seriesId, libraryIds: shownLibraryIds, contentFilters }));
    return { seriesId, libraryIds: narrowed ? shownLibraryIds : accessibleLibraryIds, contentFilters };
  }

  private async resolveLibraryIds(user: RequestUser, scopedLibraryId?: number): Promise<number[]> {
    const accessibleIds = await this.libraryService.findAccessibleLibraryIds(user);

    if (!scopedLibraryId) return accessibleIds;
    return accessibleIds.includes(scopedLibraryId) ? [scopedLibraryId] : [];
  }
}

/**
 * Books per unit, always adding up to the series' book count. Unclassified books count as volumes.
 * In a series without any volume the unplaced ones count with its chapters or issues, so a special
 * does not make a series of issues look like one that holds a volume too.
 */
function countUnits(books: { bookCount: number; chapter: number; issue: number; unplaced: number; chapterRead: number; unplacedRead: number }): {
  unitCounts: SeriesUnitCounts;
  chapterReadCount: number;
} {
  const { chapter, issue, unplaced } = books;
  const volume = Math.max(0, books.bookCount - chapter - issue);
  const joinsChapters = unplaced > 0 && unplaced === volume && chapter + issue > 0;
  if (!joinsChapters) return { unitCounts: { volume, chapter, issue }, chapterReadCount: books.chapterRead };
  return {
    unitCounts: issue > chapter ? { volume: 0, chapter, issue: issue + unplaced } : { volume: 0, chapter: chapter + unplaced, issue },
    chapterReadCount: books.chapterRead + books.unplacedRead,
  };
}

function countMemberUnits(bookCount: number, members: readonly SeriesVolumeMember[]): ReturnType<typeof countUnits> {
  const chapters = members.filter((member) => seriesUnitClass(member.unit) === 'chapter');
  const unplaced = members.filter(isUnplacedInSeries);
  return countUnits({
    bookCount,
    chapter: chapters.filter((member) => member.unit === 'chapter').length,
    issue: chapters.filter((member) => member.unit === 'issue').length,
    unplaced: unplaced.length,
    chapterRead: chapters.filter((member) => member.status === 'read').length,
    unplacedRead: unplaced.filter((member) => member.status === 'read').length,
  });
}
