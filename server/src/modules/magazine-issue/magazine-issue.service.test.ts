import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { MagazineIssue } from '@bookorbit/types';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RequestUser } from '../../common/types/request-user';
import { BookService } from '../book/book.service';
import { MagazineMetadataRepository } from '../magazine/magazine-metadata.repository';
import { ScannerService } from '../scanner/scanner.service';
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
  };
  const scanner = { reapplyMagazineIssue: vi.fn() };
  const suggestions = { deleteForBooks: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    bookService.verifyBookAccess.mockResolvedValue(undefined);
    bookService.getDetail.mockResolvedValue(book);
    bookService.updateMetadata.mockResolvedValue({ book: { ...book, title: 'Wired - February 2024' } });
    repository.isInMagazineLibrary.mockResolvedValue(true);
    repository.runOrdersByDate.mockResolvedValue(true);
    const moduleRef = await Test.createTestingModule({
      providers: [
        MagazineIssueService,
        { provide: BookService, useValue: bookService },
        { provide: MagazineMetadataRepository, useValue: repository },
        { provide: ScannerService, useValue: scanner },
        { provide: MagazineIssueSuggestionRepository, useValue: suggestions },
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
      expect(scanner.reapplyMagazineIssue).toHaveBeenCalledWith(7);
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
