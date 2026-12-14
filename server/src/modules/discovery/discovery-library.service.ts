import { Injectable } from '@nestjs/common';
import type { DiscoveryLibraryBook } from '@bookorbit/types';

import { UserBookStatusService } from '../user-book-status/user-book-status.service';
import { DiscoveryRepository, type DiscoveryScope } from './discovery.repository';
import { BookIdentityIndex, titleForms } from './lib/discovery-keys';

/** Library books looked at, for one batch, when telling which Goodreads books are already owned. */
const LIBRARY_MATCH_LIMIT = 3_000;
/**
 * Goodreads books matched in one query. Every library book by one of their authors is looked at,
 * so a long list asked about at once could pass the limit above and call owned books missing.
 */
const MATCH_BATCH_SIZE = 100;

export interface GoodreadsBookIdentity {
  workId: string;
  title: string;
  author: string | null;
}

/** Tells which books from Goodreads a viewer already has in a library they can open. */
@Injectable()
export class DiscoveryLibraryService {
  constructor(
    private readonly repo: DiscoveryRepository,
    private readonly userBookStatus: UserBookStatusService,
  ) {}

  /** The library book that is each of these, by work id, where the viewer has one, with their status on it. */
  async findCopies(scope: DiscoveryScope, books: readonly GoodreadsBookIdentity[]): Promise<Map<string, DiscoveryLibraryBook>> {
    const copies = new Map<string, DiscoveryLibraryBook>();
    const matched = new Map<string, number>();
    for (let start = 0; start < books.length; start += MATCH_BATCH_SIZE) {
      const batch = await this.matchBatch(scope, books.slice(start, start + MATCH_BATCH_SIZE));
      for (const [workId, bookId] of batch) matched.set(workId, bookId);
    }
    if (matched.size === 0) return copies;

    const statuses = await this.userBookStatus.findByBookIds(scope.userId, [...new Set(matched.values())]);
    for (const [workId, bookId] of matched) {
      copies.set(workId, { id: bookId, readStatus: statuses.get(bookId)?.status ?? null });
    }
    return copies;
  }

  /** The id of the library book that is each of these, by work id. */
  private async matchBatch(scope: DiscoveryScope, books: readonly GoodreadsBookIdentity[]): Promise<Map<string, number>> {
    const matched = new Map<string, number>();
    const titles = books.flatMap((book) => {
      const stem = book.title.split(/\s*[:;]\s+/)[0] ?? book.title;
      return stem === book.title ? [book.title] : [book.title, stem];
    });
    const authorNames = books.flatMap((book) => (book.author ? [book.author] : []));
    const rows = await this.repo.findLibraryBooksByTitleOrAuthor(scope, titles, authorNames, LIBRARY_MATCH_LIMIT);
    if (rows.length === 0) return matched;

    const library = new BookIdentityIndex<number>();
    for (const row of rows) {
      library.add(row.title, row.authors, row.bookId);
      if (row.subtitle && titleForms(row.subtitle).full) library.add(`${row.title}: ${row.subtitle}`, row.authors, row.bookId);
    }

    for (const book of books) {
      const bookId = library.find(book.title, book.author);
      if (bookId !== undefined) matched.set(book.workId, bookId);
    }
    return matched;
  }
}
