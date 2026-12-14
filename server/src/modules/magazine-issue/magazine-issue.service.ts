import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';

import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import type { RequestUser } from '../../common/types/request-user';
import { BookService } from '../book/book.service';
import type { BookDetailDto } from '../book/dto/book-detail.dto';
import { bookFieldsForEditedIssue, editOrdersByNumber, readManualMagazineIssue } from '../magazine/lib/magazine-issue-edit';
import { MagazineMetadataRepository } from '../magazine/magazine-metadata.repository';
import { ScannerService } from '../scanner/scanner.service';
import { UpdateMagazineIssueDto } from './dto/update-magazine-issue.dto';
import { MagazineIssueSuggestionRepository } from './magazine-issue-suggestion.repository';

function failureFields(error: unknown): string {
  const errorClass = error instanceof Error ? error.name : 'Error';
  return `errorClass=${errorClass} error="${sanitizeLogValue(error instanceof Error ? error.message : String(error))}"`;
}

/** Edits to a magazine issue on its book's page, and the way back to what its file says. */
@Injectable()
export class MagazineIssueService {
  private readonly logger = new Logger(MagazineIssueService.name);

  constructor(
    private readonly bookService: BookService,
    private readonly magazineMetadata: MagazineMetadataRepository,
    private readonly scanner: ScannerService,
    private readonly suggestions: MagazineIssueSuggestionRepository,
  ) {}

  /**
   * Stores the issue as edited by hand, so scans keep it, and moves the book fields that follow it
   * (series index, and the title and published date while they still read the previous issue)
   * through the book's own metadata save, which handles locks, file writes and renames. A cover
   * reading waiting for the issue is settled by the save, whether it took the reading or not.
   */
  async update(bookId: number, dto: UpdateMagazineIssueDto, user: RequestUser): Promise<BookDetailDto> {
    const event = 'magazine.update_issue';
    const startedAt = Date.now();
    this.logger.log(`[${event}] [start] bookId=${bookId} userId=${user.id} - issue edit started`);
    try {
      await this.assertEditableIssue(bookId, user);
      const book = await this.bookService.getDetail(bookId, user);
      const previous = book.magazineIssue ?? null;
      const orderedByNumber = editOrdersByNumber(await this.magazineMetadata.runOrdersByDate(bookId), book.seriesIndex, previous);
      if (dto.issueEdition && !(await this.magazineMetadata.isInNewspaperLibrary(bookId))) {
        throw new BadRequestException('Only issues in a newspaper library have an edition');
      }
      const read = readManualMagazineIssue(dto, orderedByNumber);
      if (!read.ok) throw new BadRequestException(read.reason);
      const fields = bookFieldsForEditedIssue(book, previous, read.value);
      const { book: detail } = await this.bookService.updateMetadata(bookId, fields, user, { magazineIssue: read.value.issue });
      await this.suggestions.deleteForBooks([bookId]);
      this.logger.log(
        `[${event}] [end] bookId=${bookId} durationMs=${Date.now() - startedAt} orderedByNumber=${orderedByNumber} fieldsMoved=${Object.keys(fields).length} - issue edit completed`,
      );
      return detail;
    } catch (error) {
      this.logger.warn(
        `[${event}] [fail] bookId=${bookId} userId=${user.id} durationMs=${Date.now() - startedAt} ${failureFields(error)} - issue edit failed`,
      );
      throw error;
    }
  }

  /**
   * Drops the hand edit and reads the issue from its file again, as a re-read of the library would.
   * When the file cannot be read, the edit is put back rather than leave the issue with neither.
   */
  async reset(bookId: number, user: RequestUser): Promise<BookDetailDto> {
    const event = 'magazine.reset_issue';
    const startedAt = Date.now();
    this.logger.log(`[${event}] [start] bookId=${bookId} userId=${user.id} - issue reset started`);
    try {
      await this.assertEditableIssue(bookId, user);
      const manual = await this.magazineMetadata.findManual(bookId);
      let outcome = 'unchanged';
      if (manual && (await this.magazineMetadata.deleteManual(bookId))) {
        outcome = await this.scanner.reapplyMagazineIssue(bookId);
        if (outcome === 'file_unavailable' || outcome === 'rules_unavailable') {
          await this.magazineMetadata.upsertManual(bookId, manual.issue);
          throw new ServiceUnavailableException("The issue's file cannot be read right now. Try again later.");
        }
      }
      this.logger.log(`[${event}] [end] bookId=${bookId} durationMs=${Date.now() - startedAt} outcome=${outcome} - issue reset completed`);
      return await this.bookService.getDetail(bookId, user);
    } catch (error) {
      this.logger.warn(
        `[${event}] [fail] bookId=${bookId} userId=${user.id} durationMs=${Date.now() - startedAt} ${failureFields(error)} - issue reset failed`,
      );
      throw error;
    }
  }

  /** Throws unless the user may edit the book and it is in a magazine library. */
  async assertEditableIssue(bookId: number, user: RequestUser): Promise<void> {
    await this.bookService.verifyBookAccess(bookId, user, 'editor');
    if (!(await this.magazineMetadata.isInMagazineLibrary(bookId))) {
      throw new BadRequestException('Only books in a magazine library have issue details');
    }
  }
}
