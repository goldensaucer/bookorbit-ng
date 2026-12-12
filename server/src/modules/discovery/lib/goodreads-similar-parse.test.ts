import { describe, expect, it } from 'vitest';

import { parseSimilarBooksPage } from './goodreads-similar-parse';

function listComponent(books: Array<Record<string, unknown>>): string {
  const props = JSON.stringify({ similarBooks: books.map((book) => ({ readOnlyStars: false, book })) })
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');
  return `<div data-react-class="ReactComponents.SimilarBooksList" data-react-props="${props}"></div>`;
}

function entry(workId: string, title: string, author = 'An Author'): Record<string, unknown> {
  return { bookId: `1${workId}`, workId, title, bookTitleBare: title, author: { name: author }, avgRating: 4.1, ratingsCount: 2000 };
}

function page(...components: string[]): string {
  return `<html><body><div data-react-class="ReactComponents.Breadcrumbs" data-react-props="{}"></div>${components.join('')}</body></html>`;
}

describe('parseSimilarBooksPage', () => {
  it('reads the lists in page order and leaves out the work itself', () => {
    const html = page(
      listComponent([entry('100', 'Pride and Prejudice')]),
      listComponent([entry('200', 'Jane Eyre'), entry('300', 'Little Women')]),
      listComponent([entry('400', 'Emma')]),
    );
    expect(parseSimilarBooksPage(html, '100')?.map((book) => book.title)).toEqual(['Jane Eyre', 'Little Women', 'Emma']);
  });

  it('keeps a book once when the page lists it twice', () => {
    const html = page(listComponent([entry('200', 'Jane Eyre')]), listComponent([entry('200', 'Jane Eyre'), entry('300', 'Emma')]));
    expect(parseSimilarBooksPage(html, '100')?.map((book) => book.workId)).toEqual(['200', '300']);
  });

  it('decodes entities in the props', () => {
    const html = page(listComponent([entry('200', 'Tom & Jerry "Tales"')]));
    expect(parseSimilarBooksPage(html, '100')?.[0]?.title).toBe('Tom & Jerry "Tales"');
  });

  it('skips entries it cannot use and lists it cannot read', () => {
    const broken = '<div data-react-class="ReactComponents.SimilarBooksList" data-react-props="{not json"></div>';
    const html = page(broken, listComponent([{ title: 'No ids' }, entry('200', 'Jane Eyre')]));
    expect(parseSimilarBooksPage(html, '100')?.map((book) => book.title)).toEqual(['Jane Eyre']);
  });

  it('is an empty list for a work with nothing but itself on the page', () => {
    expect(parseSimilarBooksPage(page(listComponent([entry('100', 'Obscure')])), '100')).toEqual([]);
  });

  it('is null for a page that is not a reader list at all', () => {
    expect(parseSimilarBooksPage('<html><body><h1>Page not found</h1></body></html>', '100')).toBeNull();
  });
});
