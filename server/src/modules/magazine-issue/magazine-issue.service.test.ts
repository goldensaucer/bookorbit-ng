import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { magazineIssueEditionKey, type MagazineIssue } from '@bookorbit/types';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RequestUser } from '../../common/types/request-user';
import { BookService } from '../book/book.service';
import { MagazineMetadataRepository } from '../magazine/magazine-metadata.repository';
import { ScannerService } from '../scanner/scanner.service';
import { SeriesService } from '../series/series.service';
import { UpdateMagazineIssueDto } from './dto/update-magazine-issue.dto';
import { MagazineIssueSuggestionRepository } from './magazine-issue-suggestion.repository';
import { MagazineIssueService } from './magazine-issue.service';

const user = { id: 4 } as RequestUser;
const pathIssue: MagazineIssue = {
  issueDate: '2024-03-01',
  precision: 'month',
  issueNumber: null,
  issueVolume: null,
  kind: 'regular',
  label: 'March 2024',
  source: 'path',
};
const book = {
  id: 7,
  title: 'Wired - March 2024',
  seriesName: 'Wired',
  seriesIndex: '2024.0300',
  publishedDate: '2024-03-01',
  lockedFields: [],
  magazineIssue: pathIssue,
};
const february = { issueDate: '2024-02-01', precision: 'month', issueNumber: null, issueVolume: null, kind: 'special', label: null } as const;

describe('MagazineIssueService', () => {
  let service: MagazineIssueService;
  const bookService = { verifyBookAccess: vi.fn(), getDetail: vi.fn(), updateMetadata: vi.fn() };
  const repository = {
    isInMagazineLibrary: vi.fn(),
    runOrdersByDate: vi.fn(),
    findManual: vi.fn(),
    deleteManual: vi.fn(),
    upsertManual: vi.fn(),
    isInNewspaperLibrary: vi.fn(),
    findNewspaperFilePath: vi.fn(),
  };
  const scanner = { reapplyMagazineIssue: vi.fn(), followHandEditedIssue: vi.fn(), newspaperNamingProof: vi.fn(), isFollowingHandEdits: vi.fn() };
  const suggestions = { deleteForBooks: vi.fn() };
  const series = { findUndatedSixDigitFiles: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    bookService.verifyBookAccess.mockResolvedValue(undefined);
    bookService.getDetail.mockResolvedValue(book);
    bookService.updateMetadata.mockResolvedValue({ book: { ...book, title: 'Wired - February 2024' } });
    repository.isInMagazineLibrary.mockResolvedValue(true);
    repository.runOrdersByDate.mockResolvedValue(true);
    scanner.followHandEditedIssue.mockResolvedValue({ reread: 0, continuing: false });
    scanner.newspaperNamingProof.mockResolvedValue({});
    scanner.isFollowingHandEdits.mockReturnValue(false);
    const moduleRef = await Test.createTestingModule({
      providers: [
        MagazineIssueService,
        { provide: BookService, useValue: bookService },
        { provide: MagazineMetadataRepository, useValue: repository },
        { provide: ScannerService, useValue: scanner },
        { provide: MagazineIssueSuggestionRepository, useValue: suggestions },
        { provide: SeriesService, useValue: series },
      ],
    }).compile();
    service = moduleRef.get(MagazineIssueService);
  });

  describe('update', () => {
    it('stores the issue as edited and moves the book fields that follow it in one metadata save', async () => {
      const detail = await service.update(7, { ...february }, user);

      expect(bookService.verifyBookAccess).toHaveBeenCalledWith(7, user, 'editor');
      expect(bookService.updateMetadata).toHaveBeenCalledWith(
        7,
        { seriesIndex: '2024.0200', title: 'Wired - February 2024', publishedDate: '2024-02-01' },
        user,
        {
          magazineIssue: {
            issueDate: '2024-02-01',
            precision: 'month',
            issueNumber: null,
            issueVolume: null,
            kind: 'special',
            label: 'February 2024',
            source: 'manual',
            issueEndDate: null,
            issueNumberEnd: null,
          },
        },
      );
      expect(detail.title).toBe('Wired - February 2024');
      expect(suggestions.deleteForBooks).toHaveBeenCalledWith([7]);
    });

    it("has the title's other files follow the edit, and stands when they cannot be read", async () => {
      scanner.followHandEditedIssue.mockRejectedValue(new Error('library folder offline'));

      await expect(service.update(7, { ...february }, user)).resolves.toMatchObject({ title: 'Wired - February 2024' });

      expect(scanner.followHandEditedIssue).toHaveBeenCalledWith(7);
    });

    it('follows nothing when the save fails', async () => {
      bookService.updateMetadata.mockRejectedValue(new Error('locked'));

      await expect(service.update(7, { ...february }, user)).rejects.toThrow('locked');

      expect(scanner.followHandEditedIssue).not.toHaveBeenCalled();
    });

    it('keeps a volume-ordered run in order when an issue gains a date', async () => {
      repository.runOrdersByDate.mockResolvedValue(false);
      bookService.getDetail.mockResolvedValue({
        ...book,
        title: 'Nintendo Power - Vol. 3',
        seriesName: 'Nintendo Power',
        seriesIndex: '3',
        publishedDate: null,
        magazineIssue: { ...pathIssue, issueDate: null, precision: null, issueVolume: '3', label: 'Vol. 3' },
      });

      await service.update(7, { ...february, issueDate: '1988-11-01', issueVolume: '3', kind: 'regular' }, user);

      expect(bookService.updateMetadata).toHaveBeenCalledWith(
        7,
        { title: 'Nintendo Power - November 1988 Vol. 3', publishedDate: '1988-11-01' },
        user,
        expect.objectContaining({ magazineIssue: expect.objectContaining({ label: 'November 1988 Vol. 3' }) }),
      );
    });

    it('refuses a book outside a magazine library, and a date that does not start its period', async () => {
      repository.isInMagazineLibrary.mockResolvedValueOnce(false);
      await expect(service.update(7, { ...february }, user)).rejects.toBeInstanceOf(BadRequestException);

      await expect(service.update(7, { ...february, issueDate: '2024-02-14' }, user)).rejects.toThrow(
        'The issue date must be the first day of its month',
      );
      expect(bookService.updateMetadata).not.toHaveBeenCalled();
      expect(suggestions.deleteForBooks).not.toHaveBeenCalled();
    });

    it('keeps a waiting cover reading when the save fails', async () => {
      bookService.updateMetadata.mockRejectedValueOnce(new Error('disk full'));

      await expect(service.update(7, { ...february }, user)).rejects.toThrow('disk full');
      expect(suggestions.deleteForBooks).not.toHaveBeenCalled();
    });

    it('refuses people who cannot edit the book before reading it', async () => {
      bookService.verifyBookAccess.mockRejectedValueOnce(new ForbiddenException());

      await expect(service.update(7, { ...february }, user)).rejects.toBeInstanceOf(ForbiddenException);
      expect(bookService.getDetail).not.toHaveBeenCalled();
    });
  });

  describe('reset', () => {
    const manual = { issue: { ...pathIssue, label: 'February 2024', source: 'manual' as const }, seriesIndex: '2024.0200' };

    it('drops the hand edit and reads the issue from its file again', async () => {
      repository.findManual.mockResolvedValue(manual);
      repository.deleteManual.mockResolvedValue(true);
      scanner.reapplyMagazineIssue.mockResolvedValue('updated');

      await expect(service.reset(7, user)).resolves.toBe(book);

      expect(repository.deleteManual).toHaveBeenCalledWith(7);
      expect(scanner.reapplyMagazineIssue).toHaveBeenCalledWith(7, manual.issue);
      expect(repository.upsertManual).not.toHaveBeenCalled();
    });

    it('leaves an issue nobody edited as it is', async () => {
      repository.findManual.mockResolvedValue(null);

      await service.reset(7, user);

      expect(repository.deleteManual).not.toHaveBeenCalled();
      expect(scanner.reapplyMagazineIssue).not.toHaveBeenCalled();
    });

    it('puts the edit back when the file cannot be read', async () => {
      repository.findManual.mockResolvedValue(manual);
      repository.deleteManual.mockResolvedValue(true);
      scanner.reapplyMagazineIssue.mockResolvedValue('file_unavailable');

      await expect(service.reset(7, user)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(repository.upsertManual).toHaveBeenCalledWith(7, manual.issue);
    });

    it("has the title's other files follow an edit that was dropped, and no other", async () => {
      repository.findManual.mockResolvedValue(manual);
      repository.deleteManual.mockResolvedValue(true);
      scanner.reapplyMagazineIssue.mockResolvedValue('updated');
      await service.reset(7, user);
      expect(scanner.followHandEditedIssue).toHaveBeenCalledWith(7);

      scanner.followHandEditedIssue.mockClear();
      repository.findManual.mockResolvedValue(null);
      await service.reset(7, user);
      expect(scanner.followHandEditedIssue).not.toHaveBeenCalled();

      repository.findManual.mockResolvedValue(manual);
      scanner.reapplyMagazineIssue.mockResolvedValue('file_unavailable');
      await expect(service.reset(7, user)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(scanner.followHandEditedIssue).not.toHaveBeenCalled();
    });
  });

  describe("a newspaper's six-digit days that read two ways", () => {
    const page = { seriesId: 12, libraryId: 6 };

    it('lists the undated files that read as two days, with one read both ways', async () => {
      series.findUndatedSixDigitFiles.mockResolvedValue([
        { bookId: 31, relativePath: 'Evening Post/Report 123456.pdf' },
        { bookId: 32, relativePath: 'Evening Post\\Post_251103.pdf' },
        { bookId: 33, relativePath: 'Evening Post/Post_251104 Sport.pdf' },
        { bookId: 34, relativePath: 'Evening Post/Post_111111.pdf' },
      ]);

      await expect(service.openDays(user, page)).resolves.toEqual({
        count: 2,
        example: { bookId: 32, fileName: 'Post_251103.pdf', days: { 'year-first': '2025-11-03', 'year-last': '2003-11-25' } },
        continuing: false,
      });
      expect(series.findUndatedSixDigitFiles).toHaveBeenCalledWith(user, 12, 6);
    });

    it("says when the title's files are still being read again, so some of those listed may yet be dated", async () => {
      series.findUndatedSixDigitFiles.mockResolvedValue([{ bookId: 32, relativePath: 'Evening Post/Post_251103.pdf' }]);
      scanner.isFollowingHandEdits.mockReturnValue(true);

      await expect(service.openDays(user, page)).resolves.toMatchObject({ count: 1, continuing: true });
      expect(scanner.isFollowingHandEdits).toHaveBeenCalledWith(12);
    });

    it('has nothing to offer a title with no such file, or one too long to list', async () => {
      series.findUndatedSixDigitFiles.mockResolvedValue(null);

      await expect(service.openDays(user, page)).resolves.toEqual({ count: 0, example: null, continuing: false });
    });

    it('dates the file by the order chosen, as a hand edit, and has the title follow', async () => {
      repository.findNewspaperFilePath.mockResolvedValue('Evening Post/Post_251103 Sport.pdf');
      repository.isInNewspaperLibrary.mockResolvedValue(true);
      bookService.getDetail.mockResolvedValue({ ...book, title: 'Evening Post', seriesIndex: null, publishedDate: null, magazineIssue: null });
      scanner.followHandEditedIssue.mockResolvedValue({ reread: 5, continuing: false });

      await expect(service.pickDayOrder(7, 'year-first', user)).resolves.toEqual({ reread: 5, continuing: false });

      expect(bookService.verifyBookAccess).toHaveBeenCalledWith(7, user, 'editor');
      const [, fields, , options] = bookService.updateMetadata.mock.calls[0]!;
      expect(fields).toMatchObject({ seriesIndex: '2025.1103' });
      expect(options.magazineIssue).toMatchObject({
        issueDate: '2025-11-03',
        precision: 'day',
        kind: 'supplement',
        issueEdition: 'Sport',
        label: '3 November 2025 · Sport',
        source: 'manual',
      });
      expect(scanner.followHandEditedIssue).toHaveBeenCalledWith(7);
    });

    it("keeps the kind the title learned for the file's edition, which the file would otherwise teach away", async () => {
      repository.findNewspaperFilePath.mockResolvedValue('Evening Post/Post_251103 Gardening.pdf');
      repository.isInNewspaperLibrary.mockResolvedValue(true);
      bookService.getDetail.mockResolvedValue({ ...book, title: 'Evening Post', seriesIndex: null, publishedDate: null, magazineIssue: null });

      await service.pickDayOrder(7, 'year-first', user);
      expect(bookService.updateMetadata.mock.calls[0]![3].magazineIssue).toMatchObject({ kind: 'regular', issueEdition: 'Gardening' });

      bookService.updateMetadata.mockClear();
      scanner.newspaperNamingProof.mockResolvedValue({
        sixDigits: 'year-last',
        editionKinds: { [magazineIssueEditionKey('Gardening')]: 'supplement' },
      });
      await service.pickDayOrder(7, 'year-first', user);

      expect(scanner.newspaperNamingProof).toHaveBeenCalledWith(7);
      expect(bookService.updateMetadata.mock.calls[0]![3].magazineIssue).toMatchObject({
        issueDate: '2025-11-03',
        kind: 'supplement',
        issueEdition: 'Gardening',
      });
    });

    it('reads the year last when that is the order chosen', async () => {
      repository.findNewspaperFilePath.mockResolvedValue('Evening Post/Post_251103.pdf');

      await service.pickDayOrder(7, 'year-last', user);

      expect(bookService.updateMetadata.mock.calls[0]![3].magazineIssue).toMatchObject({ issueDate: '2003-11-25', precision: 'day' });
    });

    it('gives the file the title a scan would have, unless its title is locked', async () => {
      repository.findNewspaperFilePath.mockResolvedValue('Evening Post\\Post_251103.pdf');
      const named = { ...book, title: 'Front page', seriesName: 'Evening Post', seriesIndex: null, publishedDate: null, magazineIssue: null };
      bookService.getDetail.mockResolvedValue(named);

      await service.pickDayOrder(7, 'year-first', user);
      expect(bookService.updateMetadata.mock.calls[0]![1]).toMatchObject({ title: 'Evening Post - 3 November 2025', seriesIndex: '2025.1103' });

      bookService.updateMetadata.mockClear();
      bookService.getDetail.mockResolvedValue({ ...named, lockedFields: ['title'] });
      await service.pickDayOrder(7, 'year-first', user);
      expect(bookService.updateMetadata.mock.calls[0]![1]).not.toHaveProperty('title');
    });

    it('refuses a file outside a newspaper library, and a name the order gives no day', async () => {
      repository.findNewspaperFilePath.mockResolvedValue(null);
      await expect(service.pickDayOrder(7, 'year-first', user)).rejects.toBeInstanceOf(BadRequestException);

      // No month is 25, so only the year last reads these digits as a day.
      repository.findNewspaperFilePath.mockResolvedValue('Evening Post/Post_112503.pdf');
      await expect(service.pickDayOrder(7, 'year-first', user)).rejects.toBeInstanceOf(BadRequestException);

      repository.findNewspaperFilePath.mockResolvedValue('Evening Post/Post - 2025-11-03.pdf');
      await expect(service.pickDayOrder(7, 'year-last', user)).rejects.toBeInstanceOf(BadRequestException);
      expect(bookService.updateMetadata).not.toHaveBeenCalled();
    });

    it('refuses people who cannot edit the book', async () => {
      bookService.verifyBookAccess.mockRejectedValue(new ForbiddenException());

      await expect(service.pickDayOrder(7, 'year-first', user)).rejects.toBeInstanceOf(ForbiddenException);
      expect(repository.findNewspaperFilePath).not.toHaveBeenCalled();
    });
  });
});

describe('UpdateMagazineIssueDto', () => {
  async function errorsFor(body: Record<string, unknown>) {
    return validate(plainToInstance(UpdateMagazineIssueDto, body));
  }

  it('accepts an issue with nothing but its kind, and one with every fact', async () => {
    expect(await errorsFor({ kind: 'regular' })).toHaveLength(0);
    expect(await errorsFor({ ...february, issueNumber: '142', issueVolume: '5', label: 'Holiday Special' })).toHaveLength(0);
  });

  it('refuses unknown kinds and precisions, numbers that are not whole, and long labels', async () => {
    expect(await errorsFor({ kind: 'bonus' })).not.toHaveLength(0);
    expect(await errorsFor({ ...february, precision: 'fortnight' })).not.toHaveLength(0);
    expect(await errorsFor({ ...february, issueNumber: '12a' })).not.toHaveLength(0);
    expect(await errorsFor({ ...february, issueDate: 'March 2024' })).not.toHaveLength(0);
    expect(await errorsFor({ ...february, label: 'x'.repeat(101) })).not.toHaveLength(0);
  });
});
