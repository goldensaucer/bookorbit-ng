import { Injectable } from '@nestjs/common';

import { LibraryScopeService } from '../../common/library-scope/library-scope.service';
import type { RequestUser } from '../../common/types/request-user';
import { DiscoveryRepository, type DiscoveryScope } from './discovery.repository';
import { BookIdentityIndex } from './lib/discovery-keys';
import { buildSeeds, type DiscoverySeed, type FinishedBook } from './lib/discovery-seeds';

/** The newest finished reads considered. A longer history still shapes suggestions through its latest years. */
const FINISHED_READS_LIMIT = 5_000;
const SHELF_ENTRIES_LIMIT = 5_000;

/** What a reader has finished and wants to read, in the forms suggestions are built and filtered with. */
export interface ReadingProfile {
  scope: DiscoveryScope;
  /** Every finished book that could shape suggestions, strongest first. */
  seeds: DiscoverySeed[];
  /** Finished books by title and author, in the library or on Hardcover. */
  read: BookIdentityIndex<true>;
  /** Books on the reader's Hardcover want-to-read shelf. */
  wanted: BookIdentityIndex<true>;
}

@Injectable()
export class DiscoveryProfileService {
  constructor(
    private readonly repo: DiscoveryRepository,
    private readonly libraryScope: LibraryScopeService,
  ) {}

  async scopeFor(user: RequestUser): Promise<DiscoveryScope> {
    return {
      userId: user.id,
      libraryIds: await this.libraryScope.visibleIdsOrAll(user),
      contentFilters: user.isSuperuser ? undefined : user.contentFilters,
    };
  }

  async load(user: RequestUser, now: Date = new Date()): Promise<ReadingProfile> {
    const scope = await this.scopeFor(user);
    const [reads, shelves] = await Promise.all([
      this.repo.findFinishedReads(scope, FINISHED_READS_LIMIT),
      this.repo.findShelfEntries(user.id, SHELF_ENTRIES_LIMIT),
    ]);

    // Library reads come first, so a book finished in both places keeps its link to the library copy.
    const finished: FinishedBook[] = [
      ...reads,
      ...shelves
        .filter((entry) => entry.shelf === 'read')
        .map((entry) => ({
          title: entry.title,
          authors: entry.author ? [entry.author] : [],
          isbn: null,
          bookId: null,
          endedOn: entry.finishedOn,
          rating: entry.rating,
        })),
    ];

    const read = new BookIdentityIndex<true>();
    for (const book of finished) {
      if (book.title) read.add(book.title, book.authors, true);
    }
    const wanted = new BookIdentityIndex<true>();
    for (const entry of shelves) {
      if (entry.shelf === 'want' && entry.author) wanted.add(entry.title, [entry.author], true);
    }

    return { scope, seeds: buildSeeds(finished, now), read, wanted };
  }
}
