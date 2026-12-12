import { Injectable } from '@nestjs/common';
import {
  DISCOVERY_SEED_LIMIT,
  DISCOVERY_SUGGESTION_LIMIT,
  type DiscoveryLibraryBook,
  type DiscoveryOverview,
  type DiscoverySuggestion,
  type DismissDiscoverySuggestionPayload,
} from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import { UserBookStatusService } from '../user-book-status/user-book-status.service';
import { DiscoveryHardcoverShelfService } from './discovery-hardcover-shelf.service';
import { DiscoveryProfileService, type ReadingProfile } from './discovery-profile.service';
import { DiscoveryRefreshService } from './discovery-refresh.service';
import { DiscoveryRepository, type DiscoveryScope } from './discovery.repository';
import { BookIdentityIndex, titleForms } from './lib/discovery-keys';
import { rankSuggestions, type RankSeed, type RankedSuggestion } from './lib/discovery-rank';

/** Ranked a little past the limit, so suggestions that turn out to be read library books can drop out. */
const RANK_HEADROOM = 20;
/** Library books looked at when telling which suggestions are already owned. */
const LIBRARY_MATCH_LIMIT = 3_000;

interface SeedTally {
  seeds: RankSeed[];
  used: number;
  pending: number;
  unmatched: number;
}

@Injectable()
export class DiscoveryService {
  constructor(
    private readonly repo: DiscoveryRepository,
    private readonly profiles: DiscoveryProfileService,
    private readonly refresh: DiscoveryRefreshService,
    private readonly shelves: DiscoveryHardcoverShelfService,
    private readonly userBookStatus: UserBookStatusService,
  ) {}

  /**
   * A reader's suggestions, built from what is stored: no request leaves the server here. Finished
   * books not looked up yet are counted as pending, for a refresh to pick up.
   */
  async getOverview(user: RequestUser): Promise<DiscoveryOverview> {
    const [profile, dismissed, state, goodreadsEnabled, hardcoverConnected] = await Promise.all([
      this.profiles.load(user),
      this.repo.findDismissedWorkIds(user.id),
      this.repo.findUserState(user.id),
      this.refresh.goodreadsEnabled(),
      this.shelves.isConnected(user.id),
    ]);

    const tally = await this.tallySeeds(profile);
    const ranked = rankSuggestions({
      seeds: tally.seeds,
      excludedWorkIds: new Set(dismissed),
      isRead: (title, author) => profile.read.find(title, author) !== undefined,
      limit: DISCOVERY_SUGGESTION_LIMIT + RANK_HEADROOM,
    });
    const owned = await this.findLibraryCopies(profile.scope, ranked);

    const suggestions = ranked
      .filter((entry) => owned.get(entry.book.workId)?.readStatus !== 'read')
      .slice(0, DISCOVERY_SUGGESTION_LIMIT)
      .map((entry) => this.toSuggestion(entry, owned.get(entry.book.workId) ?? null, profile));

    return {
      suggestions,
      seeds: { total: profile.seeds.length, used: tally.used, pending: tally.pending, unmatched: tally.unmatched },
      lastRefreshedAt: state?.lastRefreshedAt?.toISOString() ?? null,
      lastOutcome: state?.lastOutcome ?? null,
      run: this.refresh.status(user.id),
      goodreadsEnabled,
      hardcover: hardcoverConnected ? 'connected' : 'not_connected',
      dismissedCount: dismissed.length,
    };
  }

  async dismiss(userId: number, payload: DismissDiscoverySuggestionPayload): Promise<void> {
    await this.repo.addDismissal(userId, payload.workId, payload.title);
  }

  async restore(userId: number, workId: string): Promise<void> {
    await this.repo.removeDismissal(userId, workId);
  }

  async restoreAll(userId: number): Promise<void> {
    await this.repo.clearDismissals(userId);
  }

  /** Pairs the strongest seeds with their stored reader lists, and counts those still without one. */
  private async tallySeeds(profile: ReadingProfile): Promise<SeedTally> {
    const chosen = profile.seeds.slice(0, DISCOVERY_SEED_LIMIT);
    const lookups = new Map((await this.repo.findLookups(chosen.map((seed) => seed.key))).map((row) => [row.lookupKey, row.workId]));
    const workIds = [...new Set([...lookups.values()].flatMap((workId) => (workId ? [workId] : [])))];
    const lists = new Map((await this.repo.findSimilarLists(workIds)).map((row) => [row.workId, row.items]));

    const tally: SeedTally = { seeds: [], used: 0, pending: 0, unmatched: 0 };
    for (const seed of chosen) {
      if (!lookups.has(seed.key)) {
        tally.pending++;
        continue;
      }
      const workId = lookups.get(seed.key);
      if (!workId) {
        tally.unmatched++;
        continue;
      }
      const items = lists.get(workId);
      if (!items) {
        tally.pending++;
        continue;
      }
      tally.used++;
      tally.seeds.push({ workId, title: seed.title, bookId: seed.bookId, weight: seed.weight, items });
    }
    return tally;
  }

  /** The library book that is each suggestion, where the viewer has one, with their status on it. */
  private async findLibraryCopies(scope: DiscoveryScope, ranked: RankedSuggestion[]): Promise<Map<string, DiscoveryLibraryBook>> {
    const copies = new Map<string, DiscoveryLibraryBook>();
    if (ranked.length === 0) return copies;

    const titles = ranked.flatMap(({ book }) => {
      const stem = book.title.split(/\s*[:;]\s+/)[0] ?? book.title;
      return stem === book.title ? [book.title] : [book.title, stem];
    });
    const authorNames = ranked.flatMap(({ book }) => (book.author ? [book.author] : []));
    const rows = await this.repo.findLibraryBooksByTitleOrAuthor(scope, titles, authorNames, LIBRARY_MATCH_LIMIT);
    if (rows.length === 0) return copies;

    const library = new BookIdentityIndex<number>();
    for (const row of rows) {
      library.add(row.title, row.authors, row.bookId);
      if (row.subtitle && titleForms(row.subtitle).full) library.add(`${row.title}: ${row.subtitle}`, row.authors, row.bookId);
    }

    const matched = new Map<string, number>();
    for (const { book } of ranked) {
      const bookId = library.find(book.title, book.author);
      if (bookId !== undefined) matched.set(book.workId, bookId);
    }
    if (matched.size === 0) return copies;

    const statuses = await this.userBookStatus.findByBookIds(scope.userId, [...new Set(matched.values())]);
    for (const [workId, bookId] of matched) {
      copies.set(workId, { id: bookId, readStatus: statuses.get(bookId)?.status ?? null });
    }
    return copies;
  }

  private toSuggestion(entry: RankedSuggestion, libraryBook: DiscoveryLibraryBook | null, profile: ReadingProfile): DiscoverySuggestion {
    const { book } = entry;
    return {
      workId: book.workId,
      goodreadsBookId: book.bookId,
      title: book.title,
      author: book.author,
      coverUrl: book.imageUrl,
      rating: book.rating,
      ratingsCount: book.ratingsCount,
      pageCount: book.pageCount,
      description: book.description,
      becauseOf: entry.becauseOf,
      becauseOfCount: entry.becauseOfCount,
      libraryBook,
      onHardcoverWantToRead: profile.wanted.find(book.title, book.author) !== undefined,
    };
  }
}
