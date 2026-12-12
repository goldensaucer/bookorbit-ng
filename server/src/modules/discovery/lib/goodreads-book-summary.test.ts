import { describe, expect, it } from 'vitest';

import { pickWorkId, toSimilarBook, type GoodreadsBookSummary } from './goodreads-book-summary';

const dune: GoodreadsBookSummary = {
  bookId: '44767458',
  workId: '3634639',
  title: 'Dune (Dune, #1)',
  bookTitleBare: 'Dune',
  author: { name: 'Frank Herbert' },
  imageUrl: 'https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1555447414i/44767458._SY180_.jpg',
  numPages: 658,
  avgRating: '4.29',
  ratingsCount: 1738560,
  description: { html: '<b>Set on the desert planet Arrakis</b>, Dune is the story of the boy Paul Atreides.' },
};

describe('toSimilarBook', () => {
  it('maps a list entry, with a card-sized cover and a plain description', () => {
    expect(toSimilarBook(dune)).toEqual({
      workId: '3634639',
      bookId: '44767458',
      title: 'Dune',
      author: 'Frank Herbert',
      imageUrl: 'https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1555447414i/44767458._SY475_.jpg',
      rating: 4.29,
      ratingsCount: 1738560,
      pageCount: 658,
      description: 'Set on the desert planet Arrakis, Dune is the story of the boy Paul Atreides.',
    });
  });

  it('reads numbers sent as text and an author sent as a name', () => {
    const book = toSimilarBook({ ...dune, bookId: 44767458, workId: 3634639, author: 'Frank Herbert', ratingsCount: '1,738,560', numPages: '658' });
    expect(book).toMatchObject({ workId: '3634639', bookId: '44767458', author: 'Frank Herbert', ratingsCount: 1738560, pageCount: 658 });
  });

  it('drops an entry without ids or a title', () => {
    expect(toSimilarBook({ ...dune, workId: undefined })).toBeNull();
    expect(toSimilarBook({ ...dune, bookId: 'abc' })).toBeNull();
    expect(toSimilarBook({ ...dune, title: ' ', bookTitleBare: '' })).toBeNull();
  });

  it('leaves out a placeholder cover, a zero page count and an empty description', () => {
    const book = toSimilarBook({
      ...dune,
      imageUrl: 'https://s.gr-assets.com/assets/nophoto/book/111x148.png',
      numPages: 0,
      description: { html: '<p> </p>' },
    });
    expect(book).toMatchObject({ imageUrl: null, pageCount: null, description: null });
  });

  it('keeps paragraphs apart in a description and drops the padding in a shared name', () => {
    const book = toSimilarBook({
      ...dune,
      author: { name: 'David  Weber' },
      description: { html: '<p>First paragraph.</p><p>Second paragraph.</p>Third.<br /><br />Fourth.' },
    });
    expect(book?.author).toBe('David Weber');
    expect(book?.description).toBe('First paragraph. Second paragraph. Third. Fourth.');
  });

  it('shortens a long description at a word', () => {
    const book = toSimilarBook({ ...dune, description: { html: 'word '.repeat(400) } });
    expect(book?.description?.length).toBeLessThanOrEqual(601);
    expect(book?.description?.endsWith('word…')).toBe(true);
  });
});

describe('pickWorkId', () => {
  const studyGuide: GoodreadsBookSummary = {
    bookId: '1',
    workId: '900',
    bookTitleBare: 'Summary of Dune by Frank Herbert',
    author: { name: 'BookRags' },
    ratingsCount: 15,
  };
  const sequel: GoodreadsBookSummary = {
    bookId: '2',
    workId: '901',
    bookTitleBare: 'Dune Messiah',
    author: { name: 'Frank Herbert' },
    ratingsCount: 462619,
  };

  it('takes the hit whose title and author are the book', () => {
    expect(pickWorkId([studyGuide, sequel, dune], { title: 'Dune', author: 'Frank Herbert' }, false)).toBe('3634639');
  });

  it('finds nothing among study guides and other books by the author', () => {
    expect(pickWorkId([studyGuide, sequel], { title: 'Dune', author: 'Frank Herbert' }, false)).toBeNull();
  });

  it('does not take a same-named book by someone else', () => {
    const other: GoodreadsBookSummary = {
      bookId: '3',
      workId: '902',
      bookTitleBare: 'Dune',
      author: { name: 'Someone Else' },
      ratingsCount: 9_000_000,
    };
    expect(pickWorkId([other], { title: 'Dune', author: 'Frank Herbert' }, false)).toBeNull();
  });

  it('takes the most rated of several matching works', () => {
    const abridged: GoodreadsBookSummary = { ...dune, workId: '777', ratingsCount: 120 };
    expect(pickWorkId([abridged, dune], { title: 'Dune', author: 'Frank Herbert' }, false)).toBe('3634639');
  });

  it('goes by title alone when the book has no author', () => {
    expect(pickWorkId([sequel, dune], { title: 'Dune', author: null }, false)).toBe('3634639');
  });

  it('trusts an ISBN answer whose author agrees, whatever the edition is called', () => {
    const translated: GoodreadsBookSummary = { ...dune, bookTitleBare: 'Der Wüstenplanet', title: 'Der Wüstenplanet' };
    expect(pickWorkId([translated], { title: 'Dune', author: 'Frank Herbert' }, true)).toBe('3634639');
    expect(pickWorkId([translated], { title: 'Dune', author: 'Frank Herbert' }, false)).toBeNull();
  });

  it('does not trust an ISBN answer that agrees on neither title nor author', () => {
    expect(pickWorkId([studyGuide], { title: 'Dune', author: 'Frank Herbert' }, true)).toBeNull();
  });
});
