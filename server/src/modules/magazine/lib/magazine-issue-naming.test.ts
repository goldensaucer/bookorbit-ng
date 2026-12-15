import type { MagazineIssue } from '@bookorbit/types';
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { issueReadsDifferently, libraryFolderOf, magazineNamingKey, MagazineNamingReader, proveMagazineNaming } from './magazine-issue-naming';
import { parseMagazinePath } from './magazine-issue-parser';

const NOTHING = { naming: {}, decided: [] };

describe('proveMagazineNaming', () => {
  it('reads a lone number beside a year as the issue once the magazine numbers past twelve', () => {
    const paths = ["c't/c't 2024-03.pdf", "c't/c't 2024-12.pdf", "c't/c't 2024-13.pdf", "c't/c't 2024-14.pdf"];

    expect(proveMagazineNaming(paths).get(magazineNamingKey(paths[0]!))).toEqual({
      naming: { 'YYYY-NN': 'issue' },
      decided: ["c't/c't 2024-03.pdf", "c't/c't 2024-12.pdf"],
    });
  });

  it('takes one number past twelve as proof only when it goes on from a twelve', () => {
    expect(proveMagazineNaming(["c't/c't 2024-03.pdf", "c't/c't 2024-26.pdf"]).size).toBe(0);
    expect(proveMagazineNaming(["c't/c't 2024-11.pdf", "c't/c't 2024-12.pdf", "c't/c't 2024-13.pdf"]).size).toBe(1);
  });

  it('proves nothing for a monthly, whose names all fit both ways', () => {
    const monthly = Array.from({ length: 12 }, (_, index) => `Wired/Wired 2024-${String(index + 1).padStart(2, '0')}.pdf`);

    expect(proveMagazineNaming(monthly).size).toBe(0);
  });

  it('reads the month first beside a name that can only be read that way', () => {
    const proven = proveMagazineNaming(['Time/Time 03-05-2024.pdf', 'Time/Time 03-25-2024.pdf']);

    expect(proven.get(magazineNamingKey('Time/Time 03-05-2024.pdf'))).toEqual({
      naming: { 'NN-NN-YYYY': 'month-first' },
      decided: ['Time/Time 03-05-2024.pdf'],
    });
  });

  it('keeps each magazine to its own names, also for loose files and Windows paths', () => {
    const proven = proveMagazineNaming(["c't 2024-03.pdf", "c't 2024-13.pdf", "c't 2024-14.pdf", 'Wired 2024-03.pdf', 'Stern\\Stern 2024-03.pdf']);

    expect([...proven.keys()]).toEqual([magazineNamingKey("c't 2024-03.pdf")]);
    expect(proven.get(magazineNamingKey('Wired 2024-03.pdf'))).toBeUndefined();
  });
});

describe('issueReadsDifferently', () => {
  const stored = (path: string, overrides: Partial<MagazineIssue> = {}): MagazineIssue => ({
    ...parseMagazinePath(path),
    source: 'path',
    ...overrides,
  });

  it('tells an issue read as a month from the same name read as an issue number', () => {
    const march = stored("c't/c't 2024-03.pdf");

    expect(issueReadsDifferently(march, parseMagazinePath("c't/c't 2024-03.pdf"))).toBe(false);
    expect(issueReadsDifferently(march, parseMagazinePath("c't/c't 2024-03.pdf", { 'YYYY-NN': 'issue' }))).toBe(true);
  });

  it('lets an issue dated from inside its archive keep that date while the path names none', () => {
    const volume = stored('Nintendo Power/Volume 22.cbr', { issueDate: '1991-03-01', precision: 'month', source: 'embedded' });

    expect(issueReadsDifferently(volume, parseMagazinePath('Nintendo Power/Volume 22.cbr'))).toBe(false);
    expect(issueReadsDifferently(volume, parseMagazinePath('Nintendo Power/Volume 23.cbr'))).toBe(true);
    expect(issueReadsDifferently({ ...volume, source: 'path' }, parseMagazinePath('Nintendo Power/Volume 22.cbr'))).toBe(true);
  });

  it('counts the second half of a double issue', () => {
    const single = stored('Wired/Wired - Issue 7 2024.pdf');

    expect(issueReadsDifferently(single, parseMagazinePath('Wired/Wired - Issue 7-8 2024.pdf'))).toBe(true);
    expect(issueReadsDifferently(stored('Wired/Wired - Nov 2026.pdf'), parseMagazinePath('Wired/Wired - Nov-Dec 2026.pdf'))).toBe(true);
  });
});

describe('libraryFolderOf', () => {
  it('cuts the path below the library folder off a file, whichever way its slashes lean', () => {
    expect(libraryFolderOf('/media/magazines/Wired/2024/03.pdf', 'Wired/2024/03.pdf')).toBe('/media/magazines');
    expect(libraryFolderOf('C:\\Mags\\Wired\\2024\\03.pdf', 'Wired\\2024\\03.pdf')).toBe('C:\\Mags');
    expect(libraryFolderOf('C:\\Mags\\Wired\\03.pdf', 'Wired/03.pdf')).toBe('C:\\Mags');
  });

  it('gives nothing for a path that is not below the file', () => {
    expect(libraryFolderOf('/media/magazines/Wired/03.pdf', 'Stern/03.pdf')).toBeNull();
    expect(libraryFolderOf('/media/magazines/Wired/03.pdf', '')).toBeNull();
  });
});

describe('MagazineNamingReader', () => {
  let root: string;

  async function library(paths: string[]): Promise<void> {
    for (const path of paths) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), '');
    }
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'magazine-naming-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("settles a name from every file below its magazine's folder, and no other magazine's", async () => {
    await library([
      "c't/2023/c't 2023-03.pdf",
      "c't/2024/c't 2024-13.pdf",
      "c't/2024/c't 2024-14.pdf",
      "c't/2024/cover.jpg",
      'Wired/Wired 2024-03.pdf',
      'Wired/Wired 2024-04.pdf',
    ]);
    const reader = new MagazineNamingReader();

    expect(await reader.read(root, "c't\\2023\\c't 2023-03.pdf")).toEqual({ naming: { 'YYYY-NN': 'issue' }, decided: ["c't/2023/c't 2023-03.pdf"] });
    expect(await reader.read(root, 'Wired/Wired 2024-03.pdf')).toEqual(NOTHING);
  });

  it('gives every file of a magazine the same proof, from one listing', async () => {
    await library(["c't/c't 2024-03.pdf", "c't/c't 2024-13.pdf", "c't/c't 2024-14.pdf"]);
    const reader = new MagazineNamingReader();
    const first = await reader.read(root, "c't/c't 2024-03.pdf");
    await library(["c't/c't 2024-04.pdf"]);

    expect(await reader.read(root, "c't/c't 2024-13.pdf")).toBe(first);
    expect(first.decided).toEqual(["c't/c't 2024-03.pdf"]);
  });

  it('settles loose files and year folders at the top of the library without walking into other magazines', async () => {
    await library([
      '2023/Stern 2023-03.pdf',
      '2024/Stern 2024-13.pdf',
      '2024/Stern 2024-14.pdf',
      "c't 2024-03.pdf",
      "c't 2024-13.pdf",
      "c't 2024-14.pdf",
      "Other/c't 2024-05.pdf",
    ]);
    const reader = new MagazineNamingReader();

    expect(await reader.read(root, '2023/Stern 2023-03.pdf')).toEqual({ naming: { 'YYYY-NN': 'issue' }, decided: ['2023/Stern 2023-03.pdf'] });
    expect(await reader.read(root, "c't 2024-03.pdf")).toEqual({ naming: { 'YYYY-NN': 'issue' }, decided: ["c't 2024-03.pdf"] });
  });

  it('lists nothing for a name that reads one way, and proves nothing from a folder it cannot list', async () => {
    const reader = new MagazineNamingReader();

    expect(await reader.read(join(root, 'missing'), 'Wired/Wired - March 2024.pdf')).toEqual(NOTHING);
    expect(await reader.read(join(root, 'missing'), "c't/c't 2024-03.pdf")).toEqual(NOTHING);
  });

  it('leaves the folder unlisted for a name that reads one way, though its magazine has names that are settled', async () => {
    await library(["c't/c't 2024-03.pdf", "c't/c't 2024-13.pdf", "c't/c't 2024-14.pdf"]);
    const reader = new MagazineNamingReader();

    // Listed, the folder would hand this name its magazine's proof as well.
    expect(await reader.read(root, "c't/c't - March 2024.pdf")).toEqual(NOTHING);
    expect((await reader.read(root, "c't/c't 2024-03.pdf")).naming).toEqual({ 'YYYY-NN': 'issue' });
  });

  it('stops reading names at its budget', async () => {
    await library(["c't/c't 2024-03.pdf", "c't/c't 2024-13.pdf", "c't/c't 2024-14.pdf"]);

    expect(await new MagazineNamingReader(2).read(root, "c't/c't 2024-03.pdf")).toEqual(NOTHING);
    expect((await new MagazineNamingReader(3).read(root, "c't/c't 2024-03.pdf")).naming).toEqual({ 'YYYY-NN': 'issue' });
  });
});
