import type { MagazineIssueCoverText, MagazineIssueInput } from '@bookorbit/types';

import { parseMagazinePath } from '../magazine/lib/magazine-issue-parser';

export const ISSUE_COVERS_FEATURE = 'issue-covers';
/** Room for four short fields from a model that reasons first; a reply cut short is retried with double. */
export const ISSUE_COVER_MAX_OUTPUT_TOKENS = 1500;

/** Longer than any cover date or issue line; a longer reply is a model reading the wrong text. */
const MAX_FIELD_CHARS = 80;
const BARE_NUMBER = /^\d{1,6}$/;
const NOTHING_PRINTED = new Set(['', 'null', 'none', 'n/a', 'unknown']);

export const ISSUE_COVER_SYSTEM = `You read the front cover of one magazine issue for a personal library app. Copy, exactly as printed:
- date: the issue's cover date, such as "March 1991", "Nov/Dec 2020", "Summer 2021", "Week 23 2024" or "June 12, 2024". Not an on-sale, offer or copyright date.
- number: the issue number, such as "#142", "No. 25" or "Issue 1617".
- volume: the volume, such as "Vol. 22" or "Volume 268".
- kind: words that mark a special issue, annual, compilation or supplement, such as "Special Edition", "Annual", "Best of" or "Supplement".

Give null for anything the cover does not print. Copy only text you can read on this cover: never work out a date or number from what you know about the magazine. Leave out prices, barcodes, ISSNs, headlines and taglines.`;

export const ISSUE_COVER_USER = 'This is the front cover of a magazine issue. Copy its date, issue number, volume and kind words.';

export const ISSUE_COVER_SCHEMA = {
  type: 'object',
  properties: {
    date: { type: ['string', 'null'] },
    number: { type: ['string', 'null'] },
    volume: { type: ['string', 'null'] },
    kind: { type: ['string', 'null'] },
  },
  required: ['date', 'number', 'volume', 'kind'],
  additionalProperties: false,
};

function printedField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  if (NOTHING_PRINTED.has(text.toLowerCase()) || text.length > MAX_FIELD_CHARS) return null;
  return text;
}

/** The fields of a reply, trimmed, with blanks, "none" and overlong text read as not printed. */
export function coverTextFromReply(json: unknown): MagazineIssueCoverText {
  const reply = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
  return {
    date: printedField(reply['date']),
    number: printedField(reply['number']),
    volume: printedField(reply['volume']),
    kind: printedField(reply['kind']),
  };
}

/**
 * The issue the parser reads from a cover's text, the way it reads a file name, so a cover gives the
 * same dates, precisions, numbers and labels a path would ("November-December 2020" for a double
 * issue). A bare "142" is taken as the number or volume it was given as. Slashes become hyphens, since
 * the parser reads a slash as a folder. Null when the text gives neither a date nor a number.
 */
export function issueFromCoverText(printed: MagazineIssueCoverText): MagazineIssueInput | null {
  const number = printed.number && BARE_NUMBER.test(printed.number) ? `#${printed.number}` : printed.number;
  const volume = printed.volume && BARE_NUMBER.test(printed.volume) ? `Vol. ${printed.volume}` : printed.volume;
  const text = [printed.date, number, volume, printed.kind]
    .filter((part): part is string => Boolean(part))
    .join(' ')
    .replace(/[\\/]+/g, '-');
  if (!text) return null;

  const parse = parseMagazinePath(`Cover - ${text}.pdf`);
  if (parse.issueDate === null && parse.issueNumber === null && parse.issueVolume === null) return null;
  return {
    issueDate: parse.issueDate,
    precision: parse.precision,
    issueNumber: parse.issueNumber,
    issueVolume: parse.issueVolume,
    kind: parse.kind,
    label: parse.label,
    issueEndDate: parse.issueEndDate ?? null,
    issueNumberEnd: parse.issueNumberEnd ?? null,
  };
}
