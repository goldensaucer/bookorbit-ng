import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AuditAction,
  AuditResource,
  MAGAZINE_COVER_RUN_MAX,
  MAGAZINE_ISSUE_SUGGESTION_PAGE,
  type MagazineCoverRun,
  type MagazineIssueSuggestion,
  type MagazineIssueSuggestionsResponse,
} from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import type { BulkRunRow } from '../../db/schema';
import { BookService } from '../book/book.service';
import { BulkRunsService } from '../bulk-runs/bulk-runs.service';
import { SeriesService } from '../series/series.service';
import type { MagazinePageDto } from './dto/magazine-issue-suggestions.dto';
import { MAGAZINE_COVER_RUN_KIND } from './magazine-issue-cover-run.handler';
import { coverReadingError, MagazineIssueCoverService } from './magazine-issue-cover.service';
import { MagazineIssueSuggestionRepository } from './magazine-issue-suggestion.repository';

export function presentCoverRun(run: Omit<BulkRunRow, 'subjectIds'>, viewer: RequestUser): MagazineCoverRun {
  return {
    id: run.id,
    status: run.status,
    total: run.total,
    processed: run.processed,
    suggested: run.stats.suggested ?? 0,
    nothing: run.stats.nothing ?? 0,
    skipped: run.skipped,
    failed: run.failed,
    errorCode: run.errorCode,
    mine: run.requestedBy === viewer.id,
  };
}

/**
 * Reading the covers of a magazine's undated issues in the background, and the review list the
 * readings wait in. A magazine has one run going at a time, and a run never reads a cover that
 * already has a reading waiting.
 */
@Injectable()
export class MagazineIssueSuggestionsService {
  private readonly logger = new Logger(MagazineIssueSuggestionsService.name);

  constructor(
    private readonly suggestions: MagazineIssueSuggestionRepository,
    private readonly covers: MagazineIssueCoverService,
    private readonly series: SeriesService,
    private readonly books: BookService,
    private readonly runs: BulkRunsService,
  ) {}

  /** The first readings waiting in the magazine's order, with counts and the run going, if any. */
  async list(user: RequestUser, page: MagazinePageDto): Promise<MagazineIssueSuggestionsResponse> {
    const [undated, active] = await Promise.all([
      this.series.findUndatedIssueIds(user, page.seriesId, page.libraryId),
      this.activeRun(page.seriesId),
    ]);
    const run = active && (await this.mayFollow(active, user, page, undated)) ? presentCoverRun(active, user) : null;
    if (!undated) return { suggestions: [], pending: 0, blank: 0, unread: 0, run };

    const read = await this.suggestions.findReadings(undated);
    const pendingIds = undated.filter((id) => read.has(id));
    const shownIds = pendingIds.slice(0, MAGAZINE_ISSUE_SUGGESTION_PAGE);
    const [rows, cards] = await Promise.all([this.suggestions.findByBookIds(shownIds), this.books.findCardsByIds(user, shownIds)]);
    const rowsByBook = new Map(rows.map((row) => [row.bookId, row]));
    const suggestions = cards.flatMap((book): MagazineIssueSuggestion[] => {
      const row = rowsByBook.get(book.id);
      return row ? [{ book, reading: { printed: row.printed, issue: row.issue }, readAt: row.createdAt.toISOString() }] : [];
    });
    const blank = pendingIds.filter((id) => read.get(id) === false).length;
    return { suggestions, pending: pendingIds.length, blank, unread: undated.length - pendingIds.length, run };
  }

  /** Queues a run over the magazine's undated issues that have no reading yet, up to the run limit. */
  async startRun(user: RequestUser, page: MagazinePageDto, ip: string | null): Promise<MagazineCoverRun> {
    const event = 'magazine.start_cover_run';
    const startedAt = Date.now();
    if (!(await this.covers.status()).enabled) throw coverReadingError('COVER_READING_OFF', 'Reading issue covers is turned off on this server');

    const undated = await this.series.findUndatedIssueIds(user, page.seriesId, page.libraryId);
    if (!undated) throw new BadRequestException('This series has no issues to read covers for');
    // Someone with no undated issue in sight is told there is nothing to read, never that a run is going.
    if (undated.length > 0 && (await this.activeRun(page.seriesId))) {
      throw new ConflictException("This magazine's covers are already being read");
    }
    const read = await this.suggestions.findReadings(undated);
    const subjectIds = undated.filter((id) => !read.has(id)).slice(0, MAGAZINE_COVER_RUN_MAX);
    if (subjectIds.length === 0) throw new BadRequestException('Every undated issue already has a reading waiting');

    const run = await this.runs.create(
      {
        kind: MAGAZINE_COVER_RUN_KIND,
        subjectIds,
        options: { seriesId: page.seriesId, ...(page.libraryId ? { libraryId: page.libraryId } : {}) },
        actor: user,
        audit: {
          resource: AuditResource.Book,
          action: AuditAction.BookBulkReadIssueCovers,
          description: (count) => `Requested cover readings for ${count} undated magazine issues`,
          meta: { seriesId: page.seriesId },
        },
      },
      ip,
    );
    this.logger.log(
      `[${event}] [end] seriesId=${page.seriesId} userId=${user.id} runId=${run.id} durationMs=${Date.now() - startedAt} undated=${undated.length} alreadyRead=${read.size} queued=${subjectIds.length} - cover run queued`,
    );
    return presentCoverRun(run, user);
  }

  async runStatus(runId: string, user: RequestUser): Promise<MagazineCoverRun> {
    const run = await this.runs.readable(runId, user);
    if (run.kind !== MAGAZINE_COVER_RUN_KIND) throw new NotFoundException('Cover run not found');
    return presentCoverRun(run, user);
  }

  /** Drops readings without touching their issues; their covers can be read again by a later run. */
  async dismiss(user: RequestUser, bookIds: number[]): Promise<{ dismissed: number }> {
    const ids = [...new Set(bookIds)];
    await this.books.resolveSelectionToIds({ bookIds: ids }, user, 'editor');
    return { dismissed: await this.suggestions.deleteForBooks(ids) };
  }

  /**
   * A magazine's run shows to whoever started it and to anyone who can see an issue of the magazine.
   * Series are shared across libraries, so its counts would otherwise tell of issues in libraries the
   * viewer cannot open.
   */
  private async mayFollow(
    run: Pick<BulkRunRow, 'requestedBy'>,
    viewer: RequestUser,
    page: MagazinePageDto,
    undated: readonly number[] | null,
  ): Promise<boolean> {
    if (run.requestedBy === viewer.id || (undated?.length ?? 0) > 0) return true;
    return this.series.seesMagazineIssues(viewer, page.seriesId, page.libraryId);
  }

  private async activeRun(seriesId: number): Promise<Omit<BulkRunRow, 'subjectIds'> | null> {
    const runs = await this.runs.unfinishedOfKind(MAGAZINE_COVER_RUN_KIND);
    return runs.find((run) => run.options.seriesId === seriesId) ?? null;
  }
}
