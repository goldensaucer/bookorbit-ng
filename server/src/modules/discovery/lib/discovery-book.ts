import type { DiscoveryBook } from '@bookorbit/types';

import type { DiscoverySimilarBook } from '../../../db/schema';

/** A stored list entry in the shape the API names it. */
export function toDiscoveryBook(book: DiscoverySimilarBook): DiscoveryBook {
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
  };
}
