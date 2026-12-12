import { normalizeTitleText } from '../../../common/text-match/title-match';

const APOSTROPHES = /['‘’ʼ`]/g;
const MAX_TEXT_LENGTH = 512;

function fold(value: string): string {
  if (value.length > MAX_TEXT_LENGTH) return '';
  return normalizeTitleText(value.replace(APOSTROPHES, '').replace(/&/g, ' and '));
}

/** A title as two comparable forms: all of it, and what stands before a subtitle or a bracketed note. */
export interface TitleForms {
  full: string;
  base: string;
}

// A doubled hyphen is how book files often write the dash before a subtitle, with or without spaces.
const SUBTITLE_BREAK = /\s*[:;]\s+|\s+[-\u2013\u2014]\s+|\s*-{2,}\s*/;

/** A title as written, up to its subtitle or bracketed note: "Hellbent" for "Hellbent--An Orphan X Novel". */
export function titleStem(title: string): string {
  return (title.replace(/\s*[([].*$/, '').split(SUBTITLE_BREAK)[0] ?? '').trim();
}

export function titleForms(title: string): TitleForms {
  const full = fold(title);
  return { full, base: fold(titleStem(title)) || full };
}

/**
 * One name as a key that survives initials and name order: "Ursula K. Le Guin" and "Le Guin, Ursula"
 * agree. A name of initials only keeps them, so it still has a key.
 */
export function authorKey(name: string): string {
  const tokens = fold(name).split(' ').filter(Boolean);
  const words = tokens.filter((token) => token.length > 1);
  return (words.length > 0 ? words : tokens).sort().join(' ');
}

/** The key a Goodreads work lookup is remembered under. */
export function lookupKey(title: string, author: string | null): string | null {
  const { full } = titleForms(title);
  if (!full) return null;
  return `${full}|${author ? authorKey(author) : ''}`;
}

/**
 * Books known by title and author, for asking whether another title and author is one of them.
 *
 * Two titles are the same book when one, in full, is the other in full or the other without its
 * subtitle: "Sapiens" is "Sapiens: A Brief History of Humankind". Two subtitled titles sharing a
 * stem are not, so "Saga: Volume 1" does not stand for "Saga: Volume 2".
 */
export class BookIdentityIndex<T> {
  private readonly byFull = new Map<string, T>();
  private readonly byBase = new Map<string, T>();

  add(title: string, authors: readonly string[], value: T): void {
    const forms = titleForms(title);
    if (!forms.full) return;
    for (const author of authors) {
      const key = authorKey(author);
      if (!key) continue;
      if (!this.byFull.has(`${forms.full}|${key}`)) this.byFull.set(`${forms.full}|${key}`, value);
      if (forms.base !== forms.full && !this.byBase.has(`${forms.base}|${key}`)) this.byBase.set(`${forms.base}|${key}`, value);
    }
  }

  find(title: string, author: string | null): T | undefined {
    if (!author) return undefined;
    const key = authorKey(author);
    const forms = titleForms(title);
    if (!key || !forms.full) return undefined;
    return this.byFull.get(`${forms.full}|${key}`) ?? this.byFull.get(`${forms.base}|${key}`) ?? this.byBase.get(`${forms.full}|${key}`);
  }
}

/** Whether two titles are the same book by the rule `BookIdentityIndex` applies. */
export function sameTitle(left: string, right: string): boolean {
  const a = titleForms(left);
  const b = titleForms(right);
  if (!a.full || !b.full) return false;
  return a.full === b.full || a.base === b.full || a.full === b.base;
}

/** Whether two names are one author, by the key `BookIdentityIndex` applies. */
export function sameAuthor(left: string, right: string): boolean {
  const a = authorKey(left);
  return a.length > 0 && a === authorKey(right);
}
