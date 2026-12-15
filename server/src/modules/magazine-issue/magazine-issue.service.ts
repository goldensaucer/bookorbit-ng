import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { OpenIssueDay, OpenIssueDaysResponse, PickIssueDayOrderResponse, SixDigitDayOrder } from '@bookorbit/types';

import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import type { RequestUser } from '../../common/types/request-user';
import { BookService } from '../book/book.service';
import type { BookDetailDto } from '../book/dto/book-detail.dto';
import {
  bookFieldsForEditedIssue,
  editOrdersByNumber,
  readManualMagazineIssue,
  titleForIssueReadFromName,
} from '../magazine/lib/magazine-issue-edit';
import { parseMagazinePath, sixDigitNameOf } from '../magazine/lib/magazine-issue-parser';
import { MagazineMetadataRepository } from '../magazine/magazine-metadata.repository';
import { ScannerService } from '../scanner/scanner.service';
import { SeriesService } from '../series/series.service';
import type { MagazinePageDto } from './dto/magazine-issue-suggestions.dto';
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
    private readonly series: SeriesService,
  ) {}

  /**
   * Stores the issue as edited by hand, so scans keep it, and moves the book fields that follow it
   * (series index, and the title and published date while they still read the previous issue)
   * through the book's own metadata save, which handles locks, file writes and renames. A cover
   * reading waiting for the issue is settled by the save, whether it took the reading or not. A
   * newspaper's title learns from the edit, so its other files are read again after it.
   */
  async update(bookId: number, dto: UpdateMagazineIssueDto, user: RequestUser): Promise<BookDetailDto> {
    const detail = await this.save(bookId, dto, user);
    await this.followHandEdit(bookId);
    return detail;
  }

  private async save(bookId: number, dto: UpdateMagazineIssueDto, user: RequestUser, readFromName = false): Promise<BookDetailDto> {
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
      const named = readFromName ? titleForIssueReadFromName(book, read.value.issue.label) : null;
      if (named && named !== book.title) fields.title = named;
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
        outcome = await this.scanner.reapplyMagazineIssue(bookId, manual.issue);
        if (outcome === 'file_unavailable' || outcome === 'rules_unavailable') {
          await this.magazineMetadata.upsertManual(bookId, manual.issue);
          throw new ServiceUnavailableException("The issue's file cannot be read right now. Try again later.");
        }
        // What the title learned from the edit is gone with it.
        await this.followHandEdit(bookId);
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

  /**
   * A newspaper's undated files whose six-digit names read as two days ("251103" as 3 November 2025 or
   * 25 November 2003), which the title's names could not settle between. One is given read both ways.
   * While the title's files are still being read again after an edit, some of them may yet be dated.
   */
  async openDays(user: RequestUser, page: MagazinePageDto): Promise<OpenIssueDaysResponse> {
    const files = (await this.series.findUndatedSixDigitFiles(user, page.seriesId, page.libraryId)) ?? [];
    const open = files.flatMap(({ bookId, relativePath }): OpenIssueDay[] => {
      const days = sixDigitNameOf(relativePath);
      const [yearFirst, yearLast] = [days?.['year-first'], days?.['year-last']];
      if (!yearFirst || !yearLast || yearFirst === yearLast) return [];
      const fileName = relativePath.replace(/\\/g, '/').split('/').pop() ?? relativePath;
      return [{ bookId, fileName, days: { 'year-first': yearFirst, 'year-last': yearLast } }];
    });
    return { count: open.length, example: open[0] ?? null, continuing: this.scanner.isFollowingHandEdits(page.seriesId) };
  }

  /**
   * Dates a newspaper file by one reading of its six-digit name, as a hand edit. The title's other
   * six-digit names follow the same order, now and when files are added later. The file keeps the kind
   * its title learned for its edition: as the newest hand edit, it would teach the title any other.
   */
  async pickDayOrder(bookId: number, order: SixDigitDayOrder, user: RequestUser): Promise<PickIssueDayOrderResponse> {
    await this.assertEditableIssue(bookId, user);
    const relativePath = await this.magazineMetadata.findNewspaperFilePath(bookId);
    if (!relativePath) throw new BadRequestException('Only a file in a newspaper library has a day to choose');
    const day = sixDigitNameOf(relativePath)?.[order] ?? null;
    const unreadable = new BadRequestException("The file's name does not read as a day in that order");
    if (day === null) throw unreadable;
    const { editionKinds, sectionKeys } = await this.scanner.newspaperNamingProof(bookId);
    const read = parseMagazinePath(relativePath, { sixDigits: order, editionKinds, sectionKeys }, 'newspaper');
    if (read.issueDate !== day) throw unreadable;
    await this.save(
      bookId,
      {
        issueDate: read.issueDate,
        precision: read.precision,
        issueNumber: read.issueNumber,
        issueVolume: read.issueVolume,
        kind: read.kind,
        label: null,
        issueEndDate: read.issueEndDate ?? null,
        issueNumberEnd: read.issueNumberEnd ?? null,
        issueEdition: read.issueEdition ?? null,
      },
      user,
      true,
    );
    return this.followHandEdit(bookId);
  }

  /** Has the title's other files follow a hand edit. The edit itself stands whether or not they could be read. */
  private async followHandEdit(bookId: number): Promise<PickIssueDayOrderResponse> {
    const startedAt = Date.now();
    try {
      return await this.scanner.followHandEditedIssue(bookId);
    } catch (error) {
      this.logger.warn(
        `[magazine.follow_hand_edit] [fail] bookId=${bookId} durationMs=${Date.now() - startedAt} ${failureFields(error)} - the title's other files not re-read`,
      );
      return { reread: 0, continuing: false };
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
