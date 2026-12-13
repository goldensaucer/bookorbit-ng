import { Injectable } from '@nestjs/common';
import type { DiscoveryLibraryBook } from '@bookorbit/types';

import { UserBookStatusService } from '../user-book-status/user-book-status.service';
import { DiscoveryRepository, type DiscoveryScope } from './discovery.repository';
import { BookIdentityIndex, titleForms } from './lib/discovery-keys';

/** Library books looked at when telling which Goodreads books are already owned. */
const LIBRARY_MATCH_LIMIT = 3_000;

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
    if (books.length === 0) return copies;

    const titles = books.flatMap((book) => {
      const stem = book.title.split(/\s*[:;]\s+/)[0] ?? book.title;
      return stem === book.title ? [book.title] : [book.title, stem];
    });
    const authorNames = books.flatMap((book) => (book.author ? [book.author] : []));
    const rows = await this.repo.findLibraryBooksByTitleOrAuthor(scope, titles, authorNames, LIBRARY_MATCH_LIMIT);
    if (rows.length === 0) return copies;

    const library = new BookIdentityIndex<number>();
    for (const row of rows) {
      library.add(row.title, row.authors, row.bookId);
      if (row.subtitle && titleForms(row.subtitle).full) library.add(`${row.title}: ${row.subtitle}`, row.authors, row.bookId);
    }

    const matched = new Map<string, number>();
    for (const book of books) {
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
}
