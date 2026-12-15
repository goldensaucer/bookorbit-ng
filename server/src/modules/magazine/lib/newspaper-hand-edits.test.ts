import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

import { isNewspaperSupplementName, newspaperSectionKeys, normalizeNewspaperSectionWords, type MagazineIssue } from '@bookorbit/types';

import { handEditsByScope, issueReadsDifferently, MagazineNamingReader, settleSixDigitOrder, type HandEditedIssue } from './magazine-issue-naming';
import { parseMagazinePath } from './magazine-issue-parser';

const COURIER = 'The Daily Courier';
const courier = (day: string, edition: string) => `${COURIER}/${COURIER} - ${day} - ${edition}.pdf`;
const readerOf = (edits: HandEditedIssue[]) => new MagazineNamingReader(undefined, 'newspaper', () => Promise.resolve(handEditsByScope(edits)));

/** A newspaper's title learns from the issues someone set by hand. */
describe("a newspaper's hand-edited issues", () => {
  let root: string;

  async function put(...paths: string[]): Promise<void> {
    for (const path of paths) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), '');
    }
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'newspaper-hand-edits-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  describe('names of sections in other languages', () => {
    it('are supplements, in French, German, Spanish, Italian and Dutch', () => {
      const sections = ['Économie', 'Cahier Voyages', 'Wirtschaft', 'Rätsel', 'Deportes', 'Cultura e Spettacoli', 'Bijlage Wonen', 'Financiën'];

      expect(sections.filter((section) => !isNewspaperSupplementName(section))).toEqual([]);
    });

    it("leave an edition of the paper as the paper's", () => {
      const editions = ['Abendausgabe', 'Édition du soir', 'Edición nacional', 'Edizione della sera', 'Avondeditie', 'Morgen'];

      expect(editions.filter((edition) => isNewspaperSupplementName(edition))).toEqual([]);
    });
  });

  describe("a library's own words for its sections", () => {
    const readerBy = (words: string[], edits: HandEditedIssue[] = []) =>
      new MagazineNamingReader(
        undefined,
        'newspaper',
        () => Promise.resolve(handEditsByScope(edits)),
        () => Promise.resolve(words),
      );
    const kindOf = async (reader: MagazineNamingReader, path: string) =>
      parseMagazinePath(path, (await reader.read(join(root, 'not-listed'), path)).naming, 'newspaper').kind;

    it('make a file that carries one of them a supplement, however it is spelled, in every title', async () => {
      const reader = readerBy(['Heimat', 'Vie pratique']);

      expect(await kindOf(reader, courier('2025-11-08', 'HEIMAT'))).toBe('supplement');
      expect(await kindOf(reader, courier('2025-11-08', 'Heimat Nord'))).toBe('supplement');
      expect(await kindOf(reader, 'Le Matin/Le Matin - 2025-11-08 - Vie-Pratique.pdf')).toBe('supplement');
      expect(await kindOf(reader, courier('2025-11-08', 'Sport'))).toBe('supplement');
    });

    it('name whole words only, and leave an edition, and a special, as they are', async () => {
      const reader = readerBy(['Heimat', 'Vie pratique', 'Christmas']);

      expect(await kindOf(reader, courier('2025-11-08', 'Heimatland'))).toBe('regular');
      expect(await kindOf(reader, courier('2025-11-08', 'Vie'))).toBe('regular');
      expect(await kindOf(reader, courier('2025-11-08', 'Evening'))).toBe('regular');
      expect(await kindOf(reader, courier('2025-11-08', 'Christmas Special'))).toBe('special');
    });

    it('give way to a kind set by hand, and count beside what names and hand edits prove', async () => {
      await put(`${COURIER}/Courier_251103.pdf`, `${COURIER}/Courier_251104 Heimat.pdf`);
      const edits: HandEditedIssue[] = [
        { relativePath: courier('2025-11-07', 'Wissen'), issueDate: '2025-11-07', kind: 'regular' },
        { relativePath: `${COURIER}/Courier_251103.pdf`, issueDate: '2025-11-03', kind: 'regular' },
      ];
      const reader = readerBy(['Heimat', 'Wissen'], edits);

      const { naming } = await reader.read(root, `${COURIER}/Courier_251104 Heimat.pdf`);

      expect(naming).toEqual({ sixDigits: 'year-first', editionKinds: { wissen: 'regular' }, sectionKeys: ['heimat', 'wissen'] });
      expect(parseMagazinePath(`${COURIER}/Courier_251104 Heimat.pdf`, naming, 'newspaper')).toMatchObject({
        issueDate: '2025-11-04',
        kind: 'supplement',
      });
      expect(await kindOf(reader, courier('2025-11-08', 'Wissen'))).toBe('regular');
    });

    it('are read once for a reader, not at all for a magazine library, and give way to a list not saved yet', async () => {
      const load = vi.fn().mockResolvedValue(['Heimat']);
      const reader = new MagazineNamingReader(undefined, 'newspaper', undefined, load);
      const magazines = new MagazineNamingReader(undefined, 'magazine', undefined, load);

      await magazines.read(root, 'Wired/Wired - March 2024.pdf');
      expect(load).not.toHaveBeenCalled();
      expect(await kindOf(reader, courier('2025-11-08', 'Heimat'))).toBe('supplement');
      expect(await kindOf(reader, courier('2025-11-09', 'Heimat'))).toBe('supplement');
      expect(load).toHaveBeenCalledTimes(1);

      const unsaved = reader.withSectionWords(['Wissen']);
      expect(await kindOf(unsaved, courier('2025-11-08', 'Heimat'))).toBe('regular');
      expect(await kindOf(unsaved, courier('2025-11-08', 'Wissen'))).toBe('supplement');
    });

    it('are kept once each, as first written, without what says nothing', () => {
      expect(normalizeNewspaperSectionWords(['  Heimat ', 'heimat', 'Vie   pratique', '---', '', 'Économie'])).toEqual([
        'Heimat',
        'Vie pratique',
        'Économie',
      ]);
      expect(newspaperSectionKeys(['Life & Style', 'LIFE  STYLE', 'Économie'])).toEqual(['life style', 'economie']);
    });
  });

  describe('a kind set by hand', () => {
    const taught: HandEditedIssue = { relativePath: courier('2025-11-08', 'Wissen'), issueDate: '2025-11-08', kind: 'supplement' };

    it("is the kind of the title's other files named by the same edition, without listing its folder", async () => {
      const { naming, decided } = await readerOf([taught]).read(join(root, 'not-listed'), courier('2025-11-09', 'Wissen'));

      expect(naming).toEqual({ editionKinds: { wissen: 'supplement' } });
      expect(decided).toEqual([]);
      expect(parseMagazinePath(courier('2025-11-09', 'WISSEN'), naming, 'newspaper')).toMatchObject({ kind: 'supplement', issueEdition: 'WISSEN' });
      expect(parseMagazinePath(courier('2025-11-09', 'Wissen'), {}, 'newspaper').kind).toBe('regular');
    });

    it('leaves other editions to their own words', async () => {
      const { naming } = await readerOf([taught]).read(root, courier('2025-11-09', 'Sport'));

      expect(parseMagazinePath(courier('2025-11-09', 'Sport'), naming, 'newspaper').kind).toBe('supplement');
      expect(parseMagazinePath(courier('2025-11-09', 'Evening Edition'), naming, 'newspaper').kind).toBe('regular');
      expect(parseMagazinePath(`${COURIER}/${COURIER} - 2025-11-09.pdf`, naming, 'newspaper').kind).toBe('regular');
    });

    it('counts for more than what the words suggest', async () => {
      const edits: HandEditedIssue[] = [{ relativePath: courier('2025-11-08', 'Sport'), issueDate: '2025-11-08', kind: 'regular' }];

      const { naming } = await readerOf(edits).read(root, courier('2025-11-09', 'Sport'));

      expect(parseMagazinePath(courier('2025-11-09', 'Sport'), naming, 'newspaper').kind).toBe('regular');
    });

    it('follows the latest of two edits of the same edition', async () => {
      const edits: HandEditedIssue[] = [taught, { relativePath: courier('2025-11-07', 'wissen'), issueDate: '2025-11-07', kind: 'special' }];

      const { naming } = await readerOf(edits).read(root, courier('2025-11-09', 'Wissen'));

      expect(naming.editionKinds).toEqual({ wissen: 'special' });
    });

    it('teaches its own title only, and a magazine nothing', async () => {
      const harbour = 'Harbour Weekly/Harbour Weekly - 2025-11-09 - Wissen.pdf';
      const load = vi.fn(() => Promise.resolve(handEditsByScope([taught])));

      expect(await readerOf([taught]).read(root, harbour)).toEqual({ naming: {}, decided: [] });
      expect(await new MagazineNamingReader(undefined, 'magazine', load).read(root, courier('2025-11-09', 'Wissen'))).toEqual({
        naming: {},
        decided: [],
      });
      expect(load).not.toHaveBeenCalled();
    });

    it('is read once for all the files a reader reads', async () => {
      const load = vi.fn(() => Promise.resolve(handEditsByScope([taught])));
      const reader = new MagazineNamingReader(undefined, 'newspaper', load);

      const first = await reader.read(root, courier('2025-11-09', 'Wissen'));
      const second = await reader.read(root, courier('2025-11-10', 'Wissen'));

      expect(second).toBe(first);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('is filed by the folder of its title, the oldest first, with its path spelled with forward slashes', () => {
      const moved: HandEditedIssue = { relativePath: `${COURIER}\\${COURIER} - 2025-11-07 - Wissen.pdf`, issueDate: null, kind: 'regular' };
      const loose: HandEditedIssue = { relativePath: 'Ledger_251103.pdf', issueDate: '2025-11-03', kind: 'regular' };
      const oneWay: HandEditedIssue = {
        relativePath: 'Harbour Weekly/Harbour Weekly - 25 November 2025 - Wissen.pdf',
        issueDate: null,
        kind: 'special',
      };

      const filed = handEditsByScope([taught, loose, moved, oneWay]);

      expect([...filed.keys()]).toEqual([COURIER, '', 'Harbour Weekly']);
      expect(filed.get(COURIER)?.edits).toEqual([taught, { ...moved, relativePath: `${COURIER}/${COURIER} - 2025-11-07 - Wissen.pdf` }]);
      // Only a name that its folder's other names settle needs the folder listed.
      expect(filed.get('')).toEqual({ edits: [loose], settledByNames: true });
      expect(filed.get('Harbour Weekly')).toEqual({ edits: [oneWay], settledByNames: false });
    });

    it('makes a stored issue of that edition read differently, and no other', () => {
      const stored = (issueEdition: string | undefined): MagazineIssue => ({
        issueDate: '2025-11-09',
        precision: 'day',
        issueNumber: null,
        issueVolume: null,
        kind: 'regular',
        label: null,
        source: 'path',
        issueEndDate: null,
        issueNumberEnd: null,
        ...(issueEdition ? { issueEdition } : {}),
      });
      const naming = { editionKinds: { wissen: 'supplement' as const } };

      expect(issueReadsDifferently(stored('Wissen'), parseMagazinePath(courier('2025-11-09', 'Wissen'), naming, 'newspaper'))).toBe(true);
      expect(issueReadsDifferently(stored('Wissen'), parseMagazinePath(courier('2025-11-09', 'Wissen'), {}, 'newspaper'))).toBe(false);
      // A file without an edition keeps the kind it has, whatever it is.
      const plain = parseMagazinePath(`${COURIER}/${COURIER} - 2025-11-09.pdf`, naming, 'newspaper');
      expect(issueReadsDifferently({ ...stored(undefined), kind: 'special' }, plain)).toBe(false);
    });

    it('takes an edition named like something every object has by its words, unless the title learned a kind for it', () => {
      const file = courier('2025-11-09', 'Constructor');

      const unlearned = parseMagazinePath(file, { editionKinds: { wissen: 'supplement' } }, 'newspaper');
      expect(unlearned).toMatchObject({ kind: 'regular', issueEdition: 'Constructor' });

      const learned = parseMagazinePath(file, { editionKinds: { constructor: 'supplement' } }, 'newspaper');
      expect(learned).toMatchObject({ kind: 'supplement', issueEdition: 'Constructor' });
    });
  });

  describe('a six-digit day dated by hand', () => {
    const post = (digits: string) => `Evening Post/Post_${digits}.pdf`;
    const files = [post('251103'), post('251104'), post('251105')];

    it('says where the year sits for the names the title left open', async () => {
      await put(...files);
      const open = await new MagazineNamingReader(undefined, 'newspaper').read(root, files[1]!);
      expect(open).toEqual({ naming: {}, decided: [] });

      const yearFirst = await readerOf([{ relativePath: files[0]!, issueDate: '2025-11-03', kind: 'regular' }]).read(root, files[1]!);
      const yearLast = await readerOf([{ relativePath: files[0]!, issueDate: '2003-11-25', kind: 'regular' }]).read(root, files[1]!);

      expect(yearFirst).toEqual({ naming: { sixDigits: 'year-first' }, decided: files });
      expect(parseMagazinePath(files[1]!, yearFirst.naming, 'newspaper').issueDate).toBe('2025-11-04');
      // The year last leaves day and month to settle, which these names do: no month is 25.
      expect(yearLast.naming).toEqual({ sixDigits: 'year-last', 'NN-NN-YYYY': 'day-first' });
      expect(parseMagazinePath(files[1]!, yearLast.naming, 'newspaper').issueDate).toBe('2004-11-25');
    });

    it('teaches the kind of its edition too, once the order gives its name a date', async () => {
      await put(...files, 'Evening Post/Post_251103 Extra.pdf', 'Evening Post/Post_251104 Extra.pdf');
      const edits: HandEditedIssue[] = [{ relativePath: 'Evening Post/Post_251103 Extra.pdf', issueDate: '2025-11-03', kind: 'supplement' }];

      const { naming } = await readerOf(edits).read(root, 'Evening Post/Post_251104 Extra.pdf');

      expect(naming).toEqual({ sixDigits: 'year-first', editionKinds: { extra: 'supplement' } });
      expect(parseMagazinePath('Evening Post/Post_251104 Extra.pdf', naming, 'newspaper')).toMatchObject({
        issueDate: '2025-11-04',
        kind: 'supplement',
        issueEdition: 'Extra',
      });
    });

    it('says nothing when the date is neither reading of the name', async () => {
      await put(...files);

      const proof = await readerOf([{ relativePath: files[0]!, issueDate: '2025-12-24', kind: 'regular' }]).read(root, files[1]!);

      expect(proof.naming).toEqual({});
    });

    it('gives way to a name only one order fits', () => {
      const open = { 'year-first': '2025-11-03', 'year-last': '2003-11-25' };
      const onlyYearLast = { 'year-first': null, 'year-last': '2025-11-30' };

      expect(settleSixDigitOrder([open], 'year-first')).toBe('year-first');
      expect(settleSixDigitOrder([open, onlyYearLast], 'year-first')).toBe('year-last');
      expect(settleSixDigitOrder([open])).toBeUndefined();
    });
  });
});
