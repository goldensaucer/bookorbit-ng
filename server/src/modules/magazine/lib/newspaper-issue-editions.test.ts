import {
  formatMagazineIssueKey,
  isNewspaperSupplementName,
  magazineIssueLabel,
  newspaperSectionKeys,
  type MagazineIssueInput,
} from '@bookorbit/types';

import { manualIssueAsParse, readManualMagazineIssue } from './magazine-issue-edit';
import { issueReadsDifferently } from './magazine-issue-naming';
import { parseMagazinePath } from './magazine-issue-parser';

const PAPER = 'The Daily Courier';

function read(file: string, folders = PAPER) {
  const { issueDate, kind, label, issueEdition } = parseMagazinePath(`${folders}/${file}`, {}, 'newspaper');
  return { issueDate, kind, label, edition: issueEdition ?? null };
}

/** One day of a newspaper can be several files: the paper, its editions, and its sections and pull-outs. */
describe("a newspaper file's edition", () => {
  it.each([
    [`${PAPER} - 2025-11-08 - Sport.pdf`, 'Sport', 'supplement'],
    [`${PAPER} - 2025-11-08 Sport.pdf`, 'Sport', 'supplement'],
    ['Courier_20251108_Business.pdf', 'Business', 'supplement'],
    ['2025-11-08 Weekend Magazine.pdf', 'Weekend Magazine', 'supplement'],
    [`${PAPER} - 2025-11-08 - Sport & Racing.pdf`, 'Sport & Racing', 'supplement'],
    [`${PAPER} - 2025-11-08 - Sport Supplement.pdf`, 'Sport Supplement', 'supplement'],
    [`${PAPER} - 2025-11-08 (Evening Edition).pdf`, 'Evening Edition', 'regular'],
    [`${PAPER} 2025-11-08 Late Edition.pdf`, 'Late Edition', 'regular'],
    [`${PAPER} - Saturday 8 November 2025 - Scotland.pdf`, 'Scotland', 'regular'],
    [`${PAPER} - 2025-11-08 - 2nd Edition.pdf`, '2nd Edition', 'regular'],
    ['20251108 Evening.pdf', 'Evening', 'regular'],
    [`${PAPER} - 2025-11-08 - Christmas Special.pdf`, 'Christmas Special', 'special'],
  ])('reads the words after the date of %s as %s, a %s issue', (file, edition, kind) => {
    expect(read(file)).toEqual({ issueDate: '2025-11-08', kind, label: `8 November 2025 · ${edition}`, edition });
  });

  it.each([`${PAPER} - 2025-11-08.pdf`, 'Courier_20251108.pdf', `2025-11-08 ${PAPER}.pdf`, `${PAPER} - 8-9 November 2025.pdf`])(
    'reads none from %s, which names the paper and its day alone',
    (file) => {
      expect(read(file)).toMatchObject({ kind: 'regular', edition: null });
    },
  );

  it('keeps a number as the number, never as an edition', () => {
    expect(parseMagazinePath(`${PAPER}/${PAPER} - 2025-11-08 No. 11234.pdf`, {}, 'newspaper')).toMatchObject({
      issueNumber: '11234',
      label: '8 November 2025 #11234',
    });
    expect(read(`${PAPER} - 2025-11-08 No. 11234.pdf`).edition).toBeNull();
    expect(read(`${PAPER} - 2025-11-08 No. 11234 Sport.pdf`)).toMatchObject({ edition: 'Sport', label: '8 November 2025 #11234 · Sport' });
  });

  it('reads the edition of a file named by its day below year and month folders', () => {
    const sport = { issueDate: '2025-11-08', kind: 'supplement', label: '8 November 2025 · Sport', edition: 'Sport' };

    expect(read('08 Sport.pdf', `${PAPER}/2025/11`)).toEqual(sport);
    expect(read('1108 Sport.pdf', `${PAPER}/2025`)).toEqual(sport);
    expect(read('Sport.pdf', `${PAPER}/2025/11/08`)).toEqual(sport);
    expect(read('Courier Sport.pdf', `${PAPER}/2025/11/08`)).toEqual(sport);
    expect(read(`${PAPER}.pdf`, `${PAPER}/2025/11/08`)).toMatchObject({ issueDate: '2025-11-08', kind: 'regular', edition: null });
    expect(read('08.pdf', `${PAPER}/2025/11`)).toMatchObject({ issueDate: '2025-11-08', edition: null });
  });

  it('takes a few words, not a sentence, and nothing without a date', () => {
    const headline = 'An Extremely Long Headline About The Election Results That Goes On And On Forever';

    expect(read(`${PAPER} - 2025-11-08 - ${headline}.pdf`)).toMatchObject({ issueDate: '2025-11-08', edition: null, label: '8 November 2025' });
    expect(read(`${PAPER} - Souvenir Pullout.pdf`)).toMatchObject({ issueDate: null, edition: null });
  });

  it('is read for a newspaper only: a magazine keeps the label and kind it had', () => {
    const asMagazine = parseMagazinePath('Wired/Wired - 2025-11-08 - Sport.pdf', {}, 'magazine');

    expect(asMagazine).toMatchObject({ issueDate: '2025-11-08', kind: 'regular', label: '8 November 2025' });
    expect(asMagazine).not.toHaveProperty('issueEdition');
  });

  it('names sections and pull-outs as supplements, and other editions as the paper', () => {
    const named = (editions: Array<string | null>) => editions.map((edition) => isNewspaperSupplementName(edition));

    expect(named(['Sport', 'Weekend Magazine', 'Money', 'the puzzles pullout'])).toEqual([true, true, true, true]);
    expect(named(['Evening', 'Scotland', 'Late Edition', 'Sportsman', '', null])).toEqual([false, false, false, false, false, false]);
  });

  it.each(['Sport', 'Evening Edition', '2nd Edition', 'Sport & Racing', 'Scotland', 'Christmas Special', 'Sport Supplement', 'Supplement'])(
    'writes "%s" into a file name that reads back as the same day, kind and edition',
    (edition) => {
      const first = parseMagazinePath(`${PAPER}/${PAPER} - 2025-11-08 - ${edition}.pdf`, {}, 'newspaper');
      const key = formatMagazineIssueKey({ ...first, source: 'path' });
      const again = parseMagazinePath(`${PAPER}/2025/11/${PAPER} - ${key}.pdf`, {}, 'newspaper');

      expect(key).toBe(`2025-11-08 ${edition}`);
      expect(again).toEqual(first);
    },
  );

  it('adds the kind to a file name only when the edition does not already say it', () => {
    const issue = { issueDate: '2025-11-08', precision: 'day' as const, issueNumber: null, issueVolume: null, label: null };

    expect(formatMagazineIssueKey({ ...issue, kind: 'supplement', issueEdition: 'Racing' })).toBe('2025-11-08 Racing Supplement');
    expect(formatMagazineIssueKey({ ...issue, kind: 'special', issueEdition: 'Scotland' })).toBe('2025-11-08 Scotland Special');
    expect(formatMagazineIssueKey({ ...issue, kind: 'supplement', issueEdition: null })).toBe('2025-11-08 Supplement');
    expect(formatMagazineIssueKey({ ...issue, kind: 'regular', issueEdition: 'Evening' })).toBe('2025-11-08 Evening');
  });

  it("leaves the kind out for a section the library names itself, whose file reads back by the library's words", () => {
    const sectionKeys = newspaperSectionKeys(['Harbourside']);
    const first = parseMagazinePath(`${PAPER}/${PAPER} - 2025-11-10 Harbourside.pdf`, { sectionKeys }, 'newspaper');
    const key = formatMagazineIssueKey({ ...first, source: 'path' }, { sectionKeys });

    expect(first.kind).toBe('supplement');
    expect(key).toBe('2025-11-10 Harbourside');
    expect(parseMagazinePath(`${PAPER}/2025/11/${PAPER} - ${key}.pdf`, { sectionKeys }, 'newspaper')).toEqual(first);
    expect(formatMagazineIssueKey({ ...first, source: 'path' })).toBe('2025-11-10 Harbourside Supplement');
  });

  it('labels an issue by its date, numbers and edition', () => {
    const issue = { issueDate: '2025-11-08', precision: 'day' as const, issueNumber: null, issueVolume: null };

    expect(magazineIssueLabel({ ...issue, issueEdition: 'Sport' })).toBe('8 November 2025 · Sport');
    expect(magazineIssueLabel({ ...issue, issueNumber: '11234', issueEdition: 'Evening' })).toBe('8 November 2025 #11234 · Evening');
    expect(magazineIssueLabel({ ...issue, issueEdition: null })).toBe('8 November 2025');
    expect(magazineIssueLabel({ issueDate: null, precision: null, issueNumber: null, issueVolume: null, issueEdition: 'Sport' })).toBe('Sport');
  });

  describe('edited by hand', () => {
    const input: MagazineIssueInput = {
      issueDate: '2025-11-08',
      precision: 'day',
      issueNumber: null,
      issueVolume: null,
      kind: 'supplement',
      label: null,
    };

    it('stores the edition and puts it in the label the facts give', () => {
      const edited = readManualMagazineIssue({ ...input, issueEdition: '  Sport ' }, false);

      expect(edited).toMatchObject({
        ok: true,
        value: { issue: { issueEdition: 'Sport', label: '8 November 2025 · Sport' }, sortKey: '2025.1108' },
      });
    });

    it('stores none for an issue given none, as before editions', () => {
      const edited = readManualMagazineIssue({ ...input, issueEdition: ' ' }, false);

      expect(edited.ok && edited.value.issue).not.toHaveProperty('issueEdition');
      expect(edited).toMatchObject({ ok: true, value: { issue: { label: '8 November 2025' } } });
    });

    it('keeps the edition when a later scan reads the file', () => {
      const edited = readManualMagazineIssue({ ...input, issueEdition: 'Sport' }, false);
      const issue = edited.ok ? edited.value.issue : null;

      expect(manualIssueAsParse(issue!, PAPER, '2025.1108')).toMatchObject({ issueEdition: 'Sport', kind: 'supplement', sortKey: '2025.1108' });
    });
  });

  it('counts a stored issue as stale when its file now reads with another edition', () => {
    const stored = { ...parseMagazinePath(`${PAPER}/${PAPER} - 2025-11-08.pdf`, {}, 'newspaper'), source: 'path' as const };

    expect(issueReadsDifferently(stored, parseMagazinePath(`${PAPER}/${PAPER} - 2025-11-08.pdf`, {}, 'newspaper'))).toBe(false);
    expect(issueReadsDifferently(stored, parseMagazinePath(`${PAPER}/${PAPER} - 2025-11-08 - Sport.pdf`, {}, 'newspaper'))).toBe(true);
  });
});
