import { readFile } from 'node:fs/promises';

import {
  BadGatewayException,
  ForbiddenException,
  GatewayTimeoutException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import sharp from 'sharp';

import {
  AI_FEATURE_DEFINITIONS,
  MAGAZINE_COVER_READING_ERROR_CODES,
  type MagazineCoverReadingErrorCode,
  type MagazineIssueCoverReading,
  type MagazineIssueCoverReadingStatus,
} from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import { AiClient } from '../ai/ai-client.service';
import { isAiError, type AiImage, type AiResult } from '../ai/ai-client.types';
import { AiSettingsService } from '../ai/ai-settings.service';
import { BookService } from '../book/book.service';
import {
  coverTextFromReply,
  ISSUE_COVER_MAX_OUTPUT_TOKENS,
  ISSUE_COVER_SCHEMA,
  ISSUE_COVER_SYSTEM,
  ISSUE_COVER_USER,
  ISSUE_COVERS_FEATURE,
  issueFromCoverText,
} from './magazine-issue-cover';
import { MagazineIssueService } from './magazine-issue.service';

/** How long a reading waits for the model, retries included. */
export const ISSUE_COVER_TIMEOUT_MS = 45_000;
/** A cover's small print needs some detail, not a full-page scan. */
const LONG_EDGE = 1536;
const MAX_INPUT_PIXELS = 60_000_000;

export function coverReadingError(code: MagazineCoverReadingErrorCode, message: string): HttpException {
  const body = { message, errorCode: code };
  switch (code) {
    case 'COVER_READING_OFF':
    case 'COVER_READING_BUDGET':
      return new ForbiddenException(body);
    case 'COVER_READING_NO_COVER':
      return new NotFoundException(body);
    case 'COVER_READING_REFUSED':
      return new UnprocessableEntityException(body);
    case 'COVER_READING_TIMEOUT':
      return new GatewayTimeoutException(body);
    default:
      return new BadGatewayException(body);
  }
}

/** The `errorCode` a cover reading failed with, or null for any other error. */
export function coverReadingErrorCode(error: unknown): MagazineCoverReadingErrorCode | null {
  if (!(error instanceof HttpException)) return null;
  const response = error.getResponse();
  const code = typeof response === 'object' && response !== null ? (response as { errorCode?: unknown }).errorCode : undefined;
  return MAGAZINE_COVER_READING_ERROR_CODES.find((known) => known === code) ?? null;
}

/**
 * Reads an issue's details off its stored front cover with the admin's Vision model, for the issue
 * editor to offer. The model only copies the printed text; the issue parser decides what it means,
 * and nothing is saved until a person saves the editor.
 */
@Injectable()
export class MagazineIssueCoverService {
  private readonly logger = new Logger(MagazineIssueCoverService.name);

  constructor(
    private readonly ai: AiClient,
    private readonly aiSettings: AiSettingsService,
    private readonly bookService: BookService,
    private readonly magazineIssues: MagazineIssueService,
  ) {}

  /** On when the admin turned the feature on and the Vision slot has a model. */
  async status(): Promise<MagazineIssueCoverReadingStatus> {
    const { features, slots } = await this.aiSettings.featureConfiguration();
    const ready = AI_FEATURE_DEFINITIONS[ISSUE_COVERS_FEATURE].slots.every((slot) => slots[slot].connectionId !== null && slots[slot].model !== null);
    return { enabled: features[ISSUE_COVERS_FEATURE].enabled && ready };
  }

  /** `signal` aborts when the editor gives up, so a reading nobody waits for stops spending. */
  async read(bookId: number, user: RequestUser, signal?: AbortSignal): Promise<MagazineIssueCoverReading> {
    const event = 'magazine.read_cover';
    const startedAt = Date.now();
    this.logger.log(`[${event}] [start] bookId=${bookId} userId=${user.id} - cover reading started`);
    try {
      await this.magazineIssues.assertEditableIssue(bookId, user);
      if (!(await this.status()).enabled) throw coverReadingError('COVER_READING_OFF', 'Reading issue covers is turned off on this server');
      const image = await this.coverImage(bookId, user);
      const timeout = AbortSignal.timeout(ISSUE_COVER_TIMEOUT_MS);
      const result = await this.complete(image, user, signal ? AbortSignal.any([timeout, signal]) : timeout, timeout);
      if (result.finish === 'refused' || result.finish === 'filtered')
        throw coverReadingError('COVER_READING_REFUSED', 'The model declined the cover');

      const printed = coverTextFromReply(result.json);
      const issue = issueFromCoverText(printed);
      this.logger.log(
        `[${event}] [end] bookId=${bookId} durationMs=${Date.now() - startedAt} model=${sanitizeLogValue(result.model)} printedDate=${printed.date !== null} printedNumber=${printed.number !== null} printedVolume=${printed.volume !== null} read=${issue !== null} - cover reading completed`,
      );
      return { printed, issue };
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      const code = error instanceof HttpException ? ((error.getResponse() as { errorCode?: string }).errorCode ?? 'http') : err.constructor.name;
      this.logger.warn(
        `[${event}] [fail] bookId=${bookId} userId=${user.id} durationMs=${Date.now() - startedAt} errorClass=${err.constructor.name} code=${code} error="${sanitizeLogValue(err.message)}" - cover reading failed`,
      );
      throw error;
    }
  }

  /** The stored front cover, scaled down and re-encoded as JPEG with no metadata. */
  private async coverImage(bookId: number, user: RequestUser): Promise<AiImage> {
    const path = await this.bookService.getCoverPath(bookId, user);
    if (!path) throw coverReadingError('COVER_READING_NO_COVER', 'This issue has no cover to read');
    try {
      const output = await sharp(await readFile(path), { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
        .resize({ width: LONG_EDGE, height: LONG_EDGE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      return { mediaType: 'image/jpeg', data: output.data.toString('base64'), width: output.info.width, height: output.info.height };
    } catch {
      throw coverReadingError('COVER_READING_NO_COVER', "This issue's cover could not be opened");
    }
  }

  private async complete(image: AiImage, user: RequestUser, signal: AbortSignal, timeout: AbortSignal): Promise<AiResult> {
    try {
      return await this.ai.complete({
        feature: ISSUE_COVERS_FEATURE,
        slot: 'vision',
        system: ISSUE_COVER_SYSTEM,
        user: ISSUE_COVER_USER,
        images: [image],
        schema: ISSUE_COVER_SCHEMA,
        maxOutputTokens: ISSUE_COVER_MAX_OUTPUT_TOKENS,
        userId: user.id,
        signal,
      });
    } catch (error) {
      if (!isAiError(error)) throw error;
      switch (error.code) {
        case 'off':
        case 'slot-empty':
          throw coverReadingError('COVER_READING_OFF', 'Reading issue covers is turned off on this server');
        case 'budget':
          throw coverReadingError('COVER_READING_BUDGET', "This month's AI budget is used up");
        case 'cancelled':
          if (timeout.aborted) throw coverReadingError('COVER_READING_TIMEOUT', 'The AI provider took too long to answer');
          throw error;
        default:
          throw coverReadingError('COVER_READING_PROVIDER', 'The AI provider could not read the cover');
      }
    }
  }
}
