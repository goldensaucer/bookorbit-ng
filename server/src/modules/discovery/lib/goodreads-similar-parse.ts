import { load } from 'cheerio';

import type { DiscoverySimilarBook } from '../../../db/schema';
import { toSimilarBook, type GoodreadsBookSummary } from './goodreads-book-summary';

const LIST_SELECTOR = '[data-react-class="ReactComponents.SimilarBooksList"]';

interface SimilarBooksListProps {
  similarBooks?: Array<{ book?: GoodreadsBookSummary }>;
}

/**
 * The books on a work's "readers also enjoyed" page, in the page's order, without the work itself.
 *
 * The page carries its books as JSON props of several list components: the work on its own first,
 * then the rest. Null means the page has no such component and is not that page at all (a changed
 * layout, an error page), which is not the same as a work with nothing listed.
 */
export function parseSimilarBooksPage(html: string, sourceWorkId: string): DiscoverySimilarBook[] | null {
  const $ = load(html);
  const lists = $(LIST_SELECTOR).toArray();
  if (lists.length === 0) return null;

  const seen = new Set<string>([sourceWorkId]);
  const books: DiscoverySimilarBook[] = [];
  for (const list of lists) {
    const props = parseProps($(list).attr('data-react-props'));
    for (const entry of props?.similarBooks ?? []) {
      const book = entry.book ? toSimilarBook(entry.book) : null;
      if (!book || seen.has(book.workId)) continue;
      seen.add(book.workId);
      books.push(book);
    }
  }
  return books;
}

function parseProps(raw: string | undefined): SimilarBooksListProps | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as SimilarBooksListProps) : null;
  } catch {
    return null;
  }
}
