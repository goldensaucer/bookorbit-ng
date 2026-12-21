import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AuditAction, MAGAZINE_COVER_RUN_MAX, MAGAZINE_ISSUE_SUGGESTION_PAGE, type BookCard } from '@bookorbit/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RequestUser } from '../../common/types/request-user';
import type { BulkRunRow } from '../../db/schema';
import type { BookService } from '../book/book.service';
import type { BulkRunsService } from '../bulk-runs/bulk-runs.service';
import type { SeriesService } from '../series/series.service';
import type { MagazineIssueCoverService } from './magazine-issue-cover.service';
import type { MagazineIssueSuggestionRepository } from './magazine-issue-suggestion.repository';
import { MagazineIssueSuggestionsService } from './magazine-issue-suggestions.service';

const user = { id: 4 } as RequestUser;
const readAt = new Date('2026-12-08T09:00:00Z');
const printed = { date: 'NOV/DEC 2020', number: null, volume: '22', kind: null };
const issue = {
  issueDate: '2020-11-01',
  precision: 'month',
  issueNumber: null,
  issueVolume: '22',
  kind: 'regular',
  label: 'November-December 2020 Vol. 22',
} as const;

function runRow(overrides: Partial<BulkRunRow> = {}): BulkRunRow {
  return {
    id: '1f0c7a52-3c1e-4c6b-9a43-2f1d8e5b7a10',
    kind: 'magazine-issue-covers',
    requestedBy: 4,
    status: 'running',
    total: 3,
    processed: 1,
    succeeded: 1,
    failed: 0,
    skipped: 0,
    stats: { suggested: 1 },
    options: { seriesId: 9 },
    errorCode: null,
    ...overrides,
  } as BulkRunRow;
}

describe('MagazineIssueSuggestionsService', () => {
  const suggestions = { findReadings: vi.fn(), findByBookIds: vi.fn(), deleteForBooks: vi.fn() };
  const covers = { status: vi.fn() };
  const series = { findUndatedIssueIds: vi.fn(), seesMagazineIssues: vi.fn() };
  const books = { findCardsByIds: vi.fn(), resolveSelectionToIds: vi.fn() };
  const runs = { create: vi.fn(), readable: vi.fn(), unfinishedOfKind: vi.fn() };
  let service: MagazineIssueSuggestionsService;

  beforeEach(() => {
    vi.clearAllMocks();
    covers.status.mockResolvedValue({ enabled: true });
    series.findUndatedIssueIds.mockResolvedValue([28, 29, 30]);
    suggestions.findReadings.mockResolvedValue(new Map([[29, true]]));
    suggestions.findByBookIds.mockResolvedValue([{ bookId: 29, printed, issue, createdAt: readAt }]);
    books.findCardsByIds.mockImplementation((_user: RequestUser, ids: number[]) => Promise.resolve(ids.map((id) => ({ id }) as BookCard)));
    runs.unfinishedOfKind.mockResolvedValue([]);
    runs.create.mockImplementation((input: { subjectIds: number[] }) =>
      Promise.resolve(runRow({ status: 'queued', total: input.subjectIds.length, processed: 0, stats: {} })),
    );
    service = new MagazineIssueSuggestionsService(
      suggestions as unknown as MagazineIssueSuggestionRepository,
      covers as unknown as MagazineIssueCoverService,
      series as unknown as SeriesService,
      books as unknown as BookService,
      runs as unknown as BulkRunsService,
    );
  });

  describe('list', () => {
    it('gives the readings waiting for undated issues, with the issues still unread', async () => {
      const result = await service.list(user, { seriesId: 9 });

      expect(series.findUndatedIssueIds).toHaveBeenCalledWith(user, 9, undefined);
      expect(books.findCardsByIds).toHaveBeenCalledWith(user, [29]);
      expect(result).toEqual({
        suggestions: [{ book: { id: 29 }, reading: { printed, issue }, readAt: '2026-12-08T09:00:00.000Z' }],
        pending: 1,
        blank: 0,
        unread: 2,
        run: null,
      });
    });

    it('sends only the first page of readings, in the magazine order, and counts them all', async () => {
      const undated = Array.from({ length: MAGAZINE_ISSUE_SUGGESTION_PAGE + 5 }, (_, index) => index + 1);
      series.findUndatedIssueIds.mockResolvedValue(undated);
      suggestions.findReadings.mockResolvedValue(new Map(undated.map((id) => [id, id % 10 !== 0])));
      suggestions.findByBookIds.mockResolvedValue([]);

      const result = await service.list(user, { seriesId: 9 });

      expect(suggestions.findByBookIds).toHaveBeenCalledWith(undated.slice(0, MAGAZINE_ISSUE_SUGGESTION_PAGE));
      expect(result.pending).toBe(MAGAZINE_ISSUE_SUGGESTION_PAGE + 5);
      expect(result.blank).toBe(10);
      expect(result.unread).toBe(0);
    });

    it("shows the magazine's run while it goes, saying whether the viewer started it", async () => {
      runs.unfinishedOfKind.mockResolvedValue([runRow({ options: { seriesId: 3 } }), runRow({ requestedBy: 8 })]);

      const { run } = await service.list(user, { seriesId: 9 });

      expect(runs.unfinishedOfKind).toHaveBeenCalledWith('magazine-issue-covers');
      expect(run).toEqual({
        id: '1f0c7a52-3c1e-4c6b-9a43-2f1d8e5b7a10',
        status: 'running',
        total: 3,
        processed: 1,
        suggested: 1,
        nothing: 0,
        skipped: 0,
        failed: 0,
        errorCode: null,
        mine: false,
      });
    });

    it("keeps another account's run from someone who can see no issue of the magazine", async () => {
      runs.unfinishedOfKind.mockResolvedValue([runRow({ requestedBy: 8 })]);
      series.findUndatedIssueIds.mockResolvedValue([]);
      series.seesMagazineIssues.mockResolvedValue(false);

      await expect(service.list(user, { seriesId: 9, libraryId: 2 })).resolves.toMatchObject({ run: null });
      expect(series.seesMagazineIssues).toHaveBeenCalledWith(user, 9, 2);

      series.seesMagazineIssues.mockResolvedValue(true);
      await expect(service.list(user, { seriesId: 9, libraryId: 2 })).resolves.toMatchObject({ run: { mine: false } });
    });

    it('shows a run to whoever started it, whatever they can see of the magazine now', async () => {
      runs.unfinishedOfKind.mockResolvedValue([runRow()]);
      series.findUndatedIssueIds.mockResolvedValue([]);

      await expect(service.list(user, { seriesId: 9 })).resolves.toMatchObject({ run: { mine: true } });
      expect(series.seesMagazineIssues).not.toHaveBeenCalled();
    });

    it('has nothing for a series that is not a magazine', async () => {
      series.findUndatedIssueIds.mockResolvedValue(null);

      await expect(service.list(user, { seriesId: 9 })).resolves.toEqual({ suggestions: [], pending: 0, blank: 0, unread: 0, run: null });
      expect(suggestions.findReadings).not.toHaveBeenCalled();
    });
  });

  describe('startRun', () => {
    it('queues the undated issues whose covers have no reading yet, in order', async () => {
      const run = await service.startRun(user, { seriesId: 9, libraryId: 2 }, '127.0.0.1');

      expect(series.findUndatedIssueIds).toHaveBeenCalledWith(user, 9, 2);
      const [input, ip] = runs.create.mock.calls[0] as [
        Record<string, unknown> & { audit: { action: string; description: (count: number) => string } },
        string,
      ];
      expect(input).toMatchObject({ kind: 'magazine-issue-covers', subjectIds: [28, 30], options: { seriesId: 9, libraryId: 2 }, actor: user });
      expect(input.audit.action).toBe(AuditAction.BookBulkReadIssueCovers);
      expect(input.audit.description(2)).toBe('Requested cover readings for 2 undated magazine issues');
      expect(ip).toBe('127.0.0.1');
      expect(run).toMatchObject({ status: 'queued', total: 2, mine: true });
    });

    it('takes no more than one run holds, leaving the rest for the next run', async () => {
      series.findUndatedIssueIds.mockResolvedValue(Array.from({ length: MAGAZINE_COVER_RUN_MAX + 20 }, (_, index) => index + 1));
      suggestions.findReadings.mockResolvedValue(new Map());

      await service.startRun(user, { seriesId: 9 }, null);

      const [input] = runs.create.mock.calls[0] as [{ subjectIds: number[]; options: Record<string, unknown> }];
      expect(input.subjectIds).toHaveLength(MAGAZINE_COVER_RUN_MAX);
      expect(input.options).toEqual({ seriesId: 9 });
    });

    it('refuses while the feature is off, before reading the magazine', async () => {
      covers.status.mockResolvedValue({ enabled: false });

      await expect(service.startRun(user, { seriesId: 9 }, null)).rejects.toBeInstanceOf(ForbiddenException);
      expect(series.findUndatedIssueIds).not.toHaveBeenCalled();
    });

    it('refuses a second run for a magazine whose covers are being read', async () => {
      runs.unfinishedOfKind.mockResolvedValue([runRow({ requestedBy: 8 })]);

      await expect(service.startRun(user, { seriesId: 9 }, null)).rejects.toBeInstanceOf(ConflictException);
      expect(runs.create).not.toHaveBeenCalled();
    });

    it('says there is nothing to read, not that a run is going, to someone with no undated issue in sight', async () => {
      runs.unfinishedOfKind.mockResolvedValue([runRow({ requestedBy: 8 })]);
      series.findUndatedIssueIds.mockResolvedValue([]);

      await expect(service.startRun(user, { seriesId: 9 }, null)).rejects.toBeInstanceOf(BadRequestException);
      expect(runs.unfinishedOfKind).not.toHaveBeenCalled();
    });

    it('refuses when every undated issue already has a reading, or the series is not a magazine', async () => {
      suggestions.findReadings.mockResolvedValue(new Map([28, 29, 30].map((id) => [id, true])));
      await expect(service.startRun(user, { seriesId: 9 }, null)).rejects.toBeInstanceOf(BadRequestException);

      series.findUndatedIssueIds.mockResolvedValue(null);
      await expect(service.startRun(user, { seriesId: 9 }, null)).rejects.toBeInstanceOf(BadRequestException);
      expect(runs.create).not.toHaveBeenCalled();
    });
  });

  describe('runStatus', () => {
    it('reads a cover run, and only a cover run, its requester or a manager may see', async () => {
      runs.readable.mockResolvedValueOnce(runRow({ status: 'completed', processed: 3 }));
      await expect(service.runStatus('run', user)).resolves.toMatchObject({ status: 'completed', processed: 3, mine: true });
      expect(runs.readable).toHaveBeenCalledWith('run', user);

      runs.readable.mockResolvedValueOnce(runRow({ kind: 'book-move' }));
      await expect(service.runStatus('run', user)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('dismiss', () => {
    it('drops readings of issues the person may edit', async () => {
      suggestions.deleteForBooks.mockResolvedValue(2);

      await expect(service.dismiss(user, [28, 29, 28])).resolves.toEqual({ dismissed: 2 });
      expect(books.resolveSelectionToIds).toHaveBeenCalledWith({ bookIds: [28, 29] }, user, 'editor');
      expect(suggestions.deleteForBooks).toHaveBeenCalledWith([28, 29]);
    });

    it('drops nothing when any of the issues is out of reach', async () => {
      books.resolveSelectionToIds.mockRejectedValueOnce(new ForbiddenException());

      await expect(service.dismiss(user, [28])).rejects.toBeInstanceOf(ForbiddenException);
      expect(suggestions.deleteForBooks).not.toHaveBeenCalled();
    });
  });
});
