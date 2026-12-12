import { Injectable, Logger } from '@nestjs/common';

import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import type { NewDiscoveryShelfEntry } from '../../db/schema';
import { HardcoverClientService } from '../hardcover/hardcover-client.service';
import { HardcoverSettingsService } from '../hardcover/hardcover-settings.service';
import { HARDCOVER_STATUS } from '../hardcover/hardcover.constants';
import { DiscoveryRepository } from './discovery.repository';

export const HARDCOVER_SHELF_SOURCE = 'hardcover';
const PAGE_SIZE = 100;
/** 5,000 shelved books: enough for a long reading life, and a ceiling on one refresh's calls. */
const MAX_PAGES = 50;

const SHELVES_QUERY = `
query DiscoveryShelves($limit: Int!, $offset: Int!, $statuses: [Int!]!) {
  me {
    user_books(where: { status_id: { _in: $statuses } }, order_by: { id: asc }, limit: $limit, offset: $offset) {
      book_id
      status_id
      rating
      last_read_date
      book {
        title
        cached_contributors
      }
    }
  }
}
`;

interface ShelvesResult {
  me?: Array<{ user_books?: HardcoverShelfBook[] }>;
}

export interface HardcoverShelfBook {
  book_id: number;
  status_id: number;
  rating?: number | null;
  last_read_date?: string | null;
  book?: { title?: string | null; cached_contributors?: unknown } | null;
}

type ShelfEntry = Omit<NewDiscoveryShelfEntry, 'userId' | 'source'>;

function firstContributor(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const nested = (entry as { author?: { name?: unknown } | null }).author?.name;
    const name = typeof nested === 'string' ? nested : (entry as { name?: unknown }).name;
    if (typeof name === 'string' && name.trim().length > 0) return name.trim();
  }
  return null;
}

export function toShelfEntry(book: HardcoverShelfBook): ShelfEntry | null {
  const title = book.book?.title?.trim();
  if (!title || !Number.isInteger(book.book_id)) return null;
  const shelf = book.status_id === HARDCOVER_STATUS.READ ? 'read' : book.status_id === HARDCOVER_STATUS.WANT_TO_READ ? 'want' : null;
  if (!shelf) return null;
  const finishedOn = book.last_read_date && /^\d{4}-\d{2}-\d{2}/.test(book.last_read_date) ? book.last_read_date.slice(0, 10) : null;
  return {
    externalId: String(book.book_id),
    shelf,
    title: title.slice(0, 1000),
    author: firstContributor(book.book?.cached_contributors)?.slice(0, 500) ?? null,
    rating: typeof book.rating === 'number' && book.rating > 0 ? book.rating : null,
    finishedOn: shelf === 'read' ? finishedOn : null,
  };
}

/**
 * Keeps a copy of what a reader finished and wants to read on Hardcover, which usually reaches
 * further back than the library does. Uses the token and the permission of their Hardcover sync.
 */
@Injectable()
export class DiscoveryHardcoverShelfService {
  private readonly logger = new Logger(DiscoveryHardcoverShelfService.name);

  constructor(
    private readonly settings: HardcoverSettingsService,
    private readonly client: HardcoverClientService,
    private readonly repo: DiscoveryRepository,
  ) {}

  async isConnected(userId: number): Promise<boolean> {
    return (await this.settings.getTokenForUser(userId)) !== null;
  }

  /**
   * Replaces the reader's stored shelves with Hardcover's. A reader who is not connected has theirs
   * removed, so shelves from an account they disconnected stop shaping suggestions. A failed fetch
   * keeps what was stored.
   */
  async sync(userId: number, signal?: AbortSignal): Promise<void> {
    const token = await this.settings.getTokenForUser(userId);
    if (!token) {
      await this.repo.replaceShelfEntries(userId, HARDCOVER_SHELF_SOURCE, []);
      return;
    }

    const startedAt = Date.now();
    this.logger.log(`[discovery.hardcover_shelves] [start] userId=${userId} - shelf fetch started`);
    try {
      const entries: ShelfEntry[] = [];
      let truncated = true;
      for (let page = 0; page < MAX_PAGES; page++) {
        signal?.throwIfAborted();
        const data = await this.client.query<ShelvesResult>(userId, token, SHELVES_QUERY, {
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
          statuses: [HARDCOVER_STATUS.WANT_TO_READ, HARDCOVER_STATUS.READ],
        });
        const books = data.me?.[0]?.user_books ?? [];
        for (const book of books) {
          const entry = toShelfEntry(book);
          if (entry) entries.push(entry);
        }
        if (books.length < PAGE_SIZE) {
          truncated = false;
          break;
        }
      }
      await this.repo.replaceShelfEntries(userId, HARDCOVER_SHELF_SOURCE, entries);
      this.logger.log(
        `[discovery.hardcover_shelves] [end] userId=${userId} durationMs=${Date.now() - startedAt} entries=${entries.length} truncated=${truncated} - shelf fetch completed`,
      );
    } catch (err) {
      if (signal?.aborted) throw err;
      const errorClass = err instanceof Error ? err.constructor.name : 'UnknownError';
      const error = sanitizeLogValue(err instanceof Error ? err.message : String(err)).slice(0, 200);
      this.logger.warn(
        `[discovery.hardcover_shelves] [fail] userId=${userId} durationMs=${Date.now() - startedAt} errorClass=${errorClass} error="${error}" - shelf fetch failed`,
      );
    }
  }
}
