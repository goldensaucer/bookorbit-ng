import { Injectable } from '@nestjs/common';
import { DISCOVERY_SHELF_BOOK_LIMIT, DISCOVERY_SHELF_LIMIT, type DiscoveryShelves } from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import type { DiscoverySimilarBook } from '../../db/schema';
import { DiscoveryLibraryService } from './discovery-library.service';
import { DiscoveryProfileService } from './discovery-profile.service';
import { DiscoveryRepository } from './discovery.repository';
import { DiscoveryService } from './discovery.service';
import { toDiscoveryBook } from './lib/discovery-book';
import { rankSuggestions, uniqueSeeds, type RankSeed } from './lib/discovery-rank';
import { groupSeedsByGenre, pickDistinctShelves } from './lib/discovery-shelves';

/** Groups looked at for each shelf wanted, since one that repeats another or is mostly owned drops out. */
const CANDIDATES_PER_SHELF = 2;
/** Ranked a little past the limit, so books the library already has can drop out. */
const RANK_HEADROOM = 10;

/** A reader's suggestions as separate shelves: one per finished book, and one per genre they finish books in. */
@Injectable()
export class DiscoveryShelvesService {
  constructor(
    private readonly repo: DiscoveryRepository,
    private readonly profiles: DiscoveryProfileService,
    private readonly discovery: DiscoveryService,
    private readonly library: DiscoveryLibraryService,
  ) {}

  /** Built from what is stored, like the overview: no request leaves the server here. */
  async getShelves(user: RequestUser): Promise<DiscoveryShelves> {
    const [profile, dismissed, state] = await Promise.all([
      this.profiles.load(user),
      this.repo.findDismissedWorkIds(user.id),
      this.repo.findUserState(user.id),
    ]);
    const seeds = uniqueSeeds((await this.discovery.tallySeeds(profile)).seeds);
    const candidateLimit = DISCOVERY_SHELF_LIMIT * CANDIDATES_PER_SHELF;

    // A finished book is never suggested on the shelf of another one.
    const excludedWorkIds = new Set([...dismissed, ...seeds.map((seed) => seed.workId)]);
    const readersAlsoEnjoyed = (from: readonly RankSeed[]): DiscoverySimilarBook[] =>
      rankSuggestions({
        seeds: from,
        excludedWorkIds,
        isRead: (title, author) => profile.read.find(title, author) !== undefined,
        limit: DISCOVERY_SHELF_BOOK_LIMIT + RANK_HEADROOM,
      }).map((entry) => entry.book);

    const bySeed = seeds.slice(0, candidateLimit).map((seed) => ({ seed, books: readersAlsoEnjoyed([seed]) }));
    const genres = await this.repo.findGenresByBookIds(seeds.flatMap((seed) => (seed.bookId === null ? [] : [seed.bookId])));
    const byGenre = groupSeedsByGenre(seeds, genres)
      .slice(0, candidateLimit)
      .map((group) => ({ genre: group.genre, books: readersAlsoEnjoyed(group.seeds) }));

    const candidates = new Map<string, DiscoverySimilarBook>();
    for (const { books } of [...bySeed, ...byGenre]) {
      for (const book of books) candidates.set(book.workId, book);
    }
    const owned = await this.library.findCopies(profile.scope, [...candidates.values()]);
    const notOwned = <T extends { books: DiscoverySimilarBook[] }>(shelf: T): T => ({
      ...shelf,
      books: shelf.books.filter((book) => !owned.has(book.workId)).slice(0, DISCOVERY_SHELF_BOOK_LIMIT),
    });

    return {
      becauseYouRead: pickDistinctShelves(bySeed.map(notOwned), DISCOVERY_SHELF_LIMIT).map(({ seed, books }) => ({
        seed: { title: seed.title, bookId: seed.bookId },
        books: books.map(toDiscoveryBook),
      })),
      suggestedGenres: pickDistinctShelves(byGenre.map(notOwned), DISCOVERY_SHELF_LIMIT).map(({ genre, books }) => ({
        genre,
        books: books.map(toDiscoveryBook),
      })),
      finishedCount: profile.seeds.length,
      lastRefreshedAt: state?.lastRefreshedAt?.toISOString() ?? null,
    };
  }
}
