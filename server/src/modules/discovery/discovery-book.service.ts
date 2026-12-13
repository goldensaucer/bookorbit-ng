import { ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { DiscoveryBookSimilar, DiscoveryBookSimilarState } from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import type { DiscoverySimilarBook } from '../../db/schema';
import { DiscoveryLibraryService } from './discovery-library.service';
import { DiscoveryProfileService } from './discovery-profile.service';
import { DiscoveryRefreshService } from './discovery-refresh.service';
import { DiscoveryRepository, type DiscoveryScope } from './discovery.repository';
import { GoodreadsSimilarClient } from './goodreads-similar.client';
import { toDiscoveryBook } from './lib/discovery-book';
import { lookupNeedsAsking } from './lib/discovery-freshness';
import { lookupKey } from './lib/discovery-keys';

/** Books being asked about at once, server-wide. Each waits its turn at Goodreads, so a long queue only makes everyone wait. */
const MAX_FETCHES_IN_FLIGHT = 8;

/** A library book as Goodreads is asked about it. A null key is a book with no title to ask with. */
interface Subject {
  key: string | null;
  title: string;
  author: string | null;
  isbn: string | null;
}

interface StoredList {
  state: DiscoveryBookSimilarState;
  items: DiscoverySimilarBook[];
}

/**
 * What readers of one library book also enjoyed, for the book's own page. It shares the lookups and
 * lists a Discover refresh stores, so a finished book usually answers at once. Goodreads is asked
 * only when the reader asks for it, never by opening the page, so browsing a library sends nothing.
 */
@Injectable()
export class DiscoveryBookService {
  private readonly logger = new Logger(DiscoveryBookService.name);
  /** Fetches under way by lookup key, so two readers opening one book ask Goodreads once. */
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(
    private readonly repo: DiscoveryRepository,
    private readonly profiles: DiscoveryProfileService,
    private readonly library: DiscoveryLibraryService,
    private readonly goodreads: GoodreadsSimilarClient,
    private readonly refresh: DiscoveryRefreshService,
  ) {}

  /** Answers from what is stored: no request leaves the server here. */
  async getSimilar(user: RequestUser, bookId: number): Promise<DiscoveryBookSimilar> {
    const subject = await this.subjectFor(await this.profiles.scopeFor(user), bookId);
    return this.describe(user, subject);
  }

  /** Asks Goodreads for whatever is not stored yet, then answers as `getSimilar` does. */
  async fetchSimilar(user: RequestUser, bookId: number): Promise<DiscoveryBookSimilar> {
    if (!(await this.refresh.goodreadsEnabled())) throw new ConflictException('Goodreads is turned off on this server');
    const subject = await this.subjectFor(await this.profiles.scopeFor(user), bookId);
    if (subject.key) await this.fetchOnce(user.id, bookId, subject, subject.key);
    return this.describe(user, subject);
  }

  private async subjectFor(scope: DiscoveryScope, bookId: number): Promise<Subject> {
    const row = await this.repo.findBookForLookup(scope, bookId);
    if (!row) throw new NotFoundException('Book not found');
    const title = row.title?.trim() ?? '';
    const author = row.authors[0]?.trim() || null;
    return { key: title ? lookupKey(title, author) : null, title, author, isbn: row.isbn };
  }

  private async describe(user: RequestUser, subject: Subject): Promise<DiscoveryBookSimilar> {
    const [canFetch, stored] = await Promise.all([this.refresh.goodreadsEnabled(), this.stored(subject.key)]);
    if (stored.state !== 'ready') return { state: stored.state, canFetch, books: [] };

    // A reader's whole history is only worth loading once there is a list to take their finished books out of.
    const [profile, dismissedIds] = await Promise.all([this.profiles.load(user), this.repo.findDismissedWorkIds(user.id)]);
    const dismissed = new Set(dismissedIds);
    const candidates = stored.items.filter((item) => !dismissed.has(item.workId) && profile.read.find(item.title, item.author) === undefined);
    const owned = await this.library.findCopies(profile.scope, candidates);
    return { state: 'ready', canFetch, books: candidates.filter((item) => !owned.has(item.workId)).map(toDiscoveryBook) };
  }

  private async stored(key: string | null): Promise<StoredList> {
    if (!key) return { state: 'unmatched', items: [] };
    const [lookup] = await this.repo.findLookups([key]);
    if (lookupNeedsAsking(lookup)) return { state: 'not_fetched', items: [] };
    if (!lookup?.workId) return { state: 'unmatched', items: [] };
    const [list] = await this.repo.findSimilarLists([lookup.workId]);
    return list ? { state: 'ready', items: list.items } : { state: 'not_fetched', items: [] };
  }

  private async fetchOnce(userId: number, bookId: number, subject: Subject, key: string): Promise<void> {
    let pending = this.inFlight.get(key);
    if (!pending) {
      if (this.inFlight.size >= MAX_FETCHES_IN_FLIGHT) {
        throw new HttpException('Too many books are being looked up. Try again in a moment.', HttpStatus.TOO_MANY_REQUESTS);
      }
      pending = this.fetch(userId, bookId, subject, key).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, pending);
    }
    await pending;
  }

  private async fetch(userId: number, bookId: number, subject: Subject, key: string): Promise<void> {
    const startedAt = Date.now();
    this.logger.log(`[discovery.book_similar] [start] userId=${userId} bookId=${bookId} - fetch started`);
    let lookedUp = false;
    let listed = false;

    try {
      const [lookup] = await this.repo.findLookups([key]);
      let workId = lookup?.workId ?? null;
      if (lookupNeedsAsking(lookup)) {
        const answer = await this.goodreads.findWorkId({ title: subject.title, author: subject.author, isbn: subject.isbn });
        if (answer.outcome !== 'ok') throw new ServiceUnavailableException('Goodreads is not answering right now');
        await this.repo.saveLookup(key, answer.value);
        workId = answer.value;
        lookedUp = true;
      }

      if (workId && (await this.repo.findSimilarLists([workId])).length === 0) {
        const answer = await this.goodreads.fetchSimilar(workId);
        if (answer.outcome !== 'ok') throw new ServiceUnavailableException('Goodreads is not answering right now');
        await this.repo.saveSimilarList(workId, answer.value);
        listed = true;
      }

      this.logger.log(
        `[discovery.book_similar] [end] userId=${userId} bookId=${bookId} durationMs=${Date.now() - startedAt} matched=${workId !== null} lookedUp=${lookedUp} listed=${listed} - fetch completed`,
      );
    } catch (err) {
      const errorClass = err instanceof Error ? err.constructor.name : 'UnknownError';
      const error = sanitizeLogValue(err instanceof Error ? err.message : String(err)).slice(0, 200);
      this.logger.warn(
        `[discovery.book_similar] [fail] userId=${userId} bookId=${bookId} durationMs=${Date.now() - startedAt} errorClass=${errorClass} error="${error}" - fetch failed`,
      );
      throw err;
    }
  }
}
