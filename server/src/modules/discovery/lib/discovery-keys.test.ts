import { describe, expect, it } from 'vitest';

import { authorKey, BookIdentityIndex, lookupKey, sameAuthor, sameTitle, titleForms, titleStem } from './discovery-keys';

describe('titleForms', () => {
  it('folds case, accents and punctuation', () => {
    expect(titleForms("The Handmaid's Tale").full).toBe('the handmaids tale');
    expect(titleForms('Les Misérables').full).toBe('les miserables');
    expect(titleForms('Pride & Prejudice').full).toBe('pride and prejudice');
  });

  it('gives the stem before a subtitle or a bracketed note', () => {
    expect(titleForms('Sapiens: A Brief History of Humankind')).toEqual({ full: 'sapiens a brief history of humankind', base: 'sapiens' });
    expect(titleForms('Dune (Dune, #1)').base).toBe('dune');
    expect(titleForms('Piranesi - A Novel').base).toBe('piranesi');
  });

  it('takes a doubled hyphen for the dash before a subtitle', () => {
    expect(titleForms('Hellbent--An Orphan X Novel').base).toBe('hellbent');
    expect(titleForms('The Nowhere Man -- An Orphan X Novel').base).toBe('the nowhere man');
  });

  it('keeps the whole title when there is nothing to cut', () => {
    expect(titleForms('Dune')).toEqual({ full: 'dune', base: 'dune' });
    expect(titleForms('Catch-22').base).toBe(titleForms('Catch-22').full);
  });
});

describe('titleStem', () => {
  it('is the title as written, up to its subtitle or bracketed note', () => {
    expect(titleStem('Hellbent--An Orphan X Novel')).toBe('Hellbent');
    expect(titleStem('Orphan X: A Novel')).toBe('Orphan X');
    expect(titleStem('Dune (Dune, #1)')).toBe('Dune');
    expect(titleStem('Dune')).toBe('Dune');
  });

  it('is empty for a title that opens with a bracket', () => {
    expect(titleStem('(Un)common Sense')).toBe('');
  });
});

describe('authorKey', () => {
  it('ignores initials, punctuation and name order', () => {
    expect(authorKey('Ursula K. Le Guin')).toBe(authorKey('Le Guin, Ursula'));
    expect(authorKey('Cixin Liu')).toBe(authorKey('Liu Cixin'));
  });

  it('keeps a name made only of initials', () => {
    expect(authorKey('K. J.')).toBe('j k');
  });

  it('tells different authors apart', () => {
    expect(sameAuthor('Frank Herbert', 'Brian Herbert')).toBe(false);
    expect(sameAuthor('', '')).toBe(false);
  });
});

describe('sameTitle', () => {
  it('matches a title with and without its subtitle', () => {
    expect(sameTitle('Sapiens', 'Sapiens: A Brief History of Humankind')).toBe(true);
    expect(sameTitle('Dune (Dune, #1)', 'Dune')).toBe(true);
    expect(sameTitle('Hellbent', 'Hellbent--An Orphan X Novel')).toBe(true);
  });

  it('does not match two subtitled titles that share a stem', () => {
    expect(sameTitle('Saga: Volume 1', 'Saga: Volume 2')).toBe(false);
  });

  it('does not match an empty title', () => {
    expect(sameTitle('', '')).toBe(false);
  });
});

describe('lookupKey', () => {
  it('is the same for editions that spell the title and author differently', () => {
    expect(lookupKey('The Left Hand of Darkness', 'Ursula K. Le Guin')).toBe(lookupKey('the left hand of darkness', 'Ursula Le Guin'));
  });

  it('is null without a usable title', () => {
    expect(lookupKey('???', 'Someone')).toBeNull();
  });
});

describe('BookIdentityIndex', () => {
  it('finds a book by any of its authors', () => {
    const index = new BookIdentityIndex<number>();
    index.add('Good Omens', ['Terry Pratchett', 'Neil Gaiman'], 7);
    expect(index.find('Good Omens', 'Neil Gaiman')).toBe(7);
    expect(index.find('Good Omens', 'Someone Else')).toBeUndefined();
  });

  it('finds a subtitled title from its stem and the stem from the subtitled title', () => {
    const index = new BookIdentityIndex<number>();
    index.add('Sapiens', ['Yuval Noah Harari'], 1);
    index.add('Educated: A Memoir', ['Tara Westover'], 2);
    expect(index.find('Sapiens: A Brief History of Humankind', 'Yuval Noah Harari')).toBe(1);
    expect(index.find('Educated', 'Tara Westover')).toBe(2);
  });

  it('keeps volumes of one series apart', () => {
    const index = new BookIdentityIndex<number>();
    index.add('Saga: Volume 1', ['Brian K. Vaughan'], 1);
    expect(index.find('Saga: Volume 2', 'Brian K. Vaughan')).toBeUndefined();
  });

  it('finds nothing without an author', () => {
    const index = new BookIdentityIndex<number>();
    index.add('Dune', ['Frank Herbert'], 1);
    expect(index.find('Dune', null)).toBeUndefined();
  });
});
