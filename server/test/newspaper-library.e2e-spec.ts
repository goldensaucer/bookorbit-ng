import { randomUUID } from 'crypto';
import { mkdir, rename, writeFile } from 'fs/promises';
import { join } from 'path';

import { and, eq, inArray, sql } from 'drizzle-orm';

import {
  DEFAULT_NEWSPAPER_FILE_PATTERN,
  NEWSPAPER_MONTH_PAGING_MIN_ISSUES,
  type BookDetail,
  type BulkRenamePreviewPage,
  type LibraryContentType,
  type MagazineIssueGapsResponse,
  type MagazineIssuePreview,
  type OpenIssueDaysResponse,
  type SeriesBookIdsResponse,
  type SeriesBooksPage,
  type SeriesNextBookResponse,
  type SeriesPage,
} from '@bookorbit/types';

import { normalizeMetadataTextKey } from '../src/common/utils/metadata-text-normalize.utils';
import * as schema from '../src/db/schema';
import { createPdfFixture } from './e2e/metadata-write/metadata-write-fixture-builder';
import {
  authHeader,
  closeMetadataWriteE2EContext,
  createLibraryWithFolder,
  createMetadataWriteE2EContext,
  createUserAndLogin,
  locateBookFileByRelPath,
  triggerAndWaitForLibraryScan,
  type CreatedLibrary,
  type MetadataWriteE2EContext,
} from './e2e/metadata-write/metadata-write-harness';

const SCENARIO_TIMEOUT_MS = 120_000;
const DAY_MS = 86_400_000;

/** A newspaper library: day-named files of one paper scan into one title, and a long run browses by month. */
describe('Newspaper library (e2e)', { timeout: SCENARIO_TIMEOUT_MS }, () => {
  let ctx!: MetadataWriteE2EContext;
  let inoSequence = 990_000;

  beforeAll(async () => {
    ctx = await createMetadataWriteE2EContext();
  });

  afterAll(async () => {
    await closeMetadataWriteE2EContext(ctx);
  });

  /** A name ending in digits could itself read as a date or an issue number. */
  function lettersOnly(): string {
    return randomUUID()
      .slice(0, 8)
      .replace(/\d/g, (digit) => 'ghijklmnop'.charAt(Number(digit)));
  }

  async function detail(bookId: number): Promise<BookDetail> {
    const response = await ctx.app.inject({ method: 'GET', url: `/api/v1/books/${bookId}`, headers: authHeader(ctx.adminToken) });
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as BookDetail;
  }

  function listing(seriesId: number, query: string, token = ctx.adminToken) {
    return ctx.app.inject({ method: 'GET', url: `/api/v1/series/${seriesId}/books?${query}`, headers: authHeader(token) });
  }

  async function seriesBooks(seriesId: number, query: string): Promise<SeriesBooksPage> {
    const response = await listing(seriesId, query);
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as SeriesBooksPage;
  }

  function labels(page: SeriesBooksPage): Array<string | null | undefined> {
    return page.items.map((item) => item.magazineIssue?.label);
  }

  async function libraryOf(contentType: LibraryContentType): Promise<CreatedLibrary> {
    const library = await createLibraryWithFolder(ctx, { name: `${contentType}-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType }).where(eq(schema.libraries.id, library.libraryId));
    return library;
  }

  /**
   * A run as a scan leaves it, written straight to the tables: one issue a day from `firstDay`, then
   * `undated` issues whose names gave no date. Added newest first, so added order cannot stand in for issue order.
   */
  async function seedDailyRun(target: CreatedLibrary, firstDay: string, days: number, undated = 0): Promise<{ seriesId: number; name: string }> {
    const name = `Daily Courier ${lettersOnly()}`;
    const [series] = await ctx.db
      .insert(schema.bookSeries)
      .values({ name, normalizedName: normalizeMetadataTextKey(name)! })
      .returning({ id: schema.bookSeries.id });
    const seriesId = series!.id;
    const start = Date.parse(`${firstDay}T00:00:00Z`);
    const issues = [
      ...Array.from({ length: days }, (_, offset) => new Date(start + offset * DAY_MS).toISOString().slice(0, 10)),
      ...Array.from({ length: undated }, () => null),
    ].reverse();

    const books = await ctx.db
      .insert(schema.books)
      .values(
        issues.map(() => ({
          libraryId: target.libraryId,
          libraryFolderId: target.libraryFolderId,
          folderPath: `${target.folderPath}/${randomUUID()}`,
          status: 'present' as const,
        })),
      )
      .returning({ id: schema.books.id });
    const rows = issues.map((issueDate, index) => {
      const fileName = issueDate ? `${name} - ${issueDate}.pdf` : `${name} - loose ${lettersOnly()}.pdf`;
      return {
        bookId: books[index]!.id,
        issueDate,
        fileName,
        seriesIndex: issueDate ? `${issueDate.slice(0, 4)}.${issueDate.slice(5, 7)}${issueDate.slice(8, 10)}` : null,
      };
    });
    await ctx.db.insert(schema.bookMetadata).values(
      rows.map((row) => ({
        bookId: row.bookId,
        title: row.fileName,
        seriesId,
        seriesName: name,
        seriesIndex: row.seriesIndex,
        coverSource: 'extracted' as const,
        lockedFields: [],
      })),
    );
    const files = await ctx.db
      .insert(schema.bookFiles)
      .values(
        rows.map((row) => ({
          bookId: row.bookId,
          libraryFolderId: target.libraryFolderId,
          absolutePath: `${target.folderPath}/${name}/${row.fileName}`,
          relPath: `${name}/${row.fileName}`,
          ino: BigInt((inoSequence += 1)),
          sizeBytes: 2048,
          format: 'pdf' as const,
          role: 'content' as const,
        })),
      )
      .returning({ id: schema.bookFiles.id, bookId: schema.bookFiles.bookId });
    for (const file of files) await ctx.db.update(schema.books).set({ primaryFileId: file.id }).where(eq(schema.books.id, file.bookId));
    await ctx.db
      .insert(schema.bookSeriesMemberships)
      .values(rows.map((row) => ({ bookId: row.bookId, seriesId, seriesIndex: row.seriesIndex, displayOrder: 0 })));
    await ctx.db.insert(schema.magazineMetadata).values(
      rows.map((row) => ({
        bookId: row.bookId,
        issueDate: row.issueDate,
        issueDatePrecision: row.issueDate ? ('day' as const) : null,
        issueLabel: row.issueDate
          ? new Date(`${row.issueDate}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
          : null,
      })),
    );
    return { seriesId, name };
  }

  it('is created as its own kind of library, one issue per file, with a front page shape and a month folder in its file names', async () => {
    const folder = `${ctx.fixture.booksPath}/newspapers-create-${randomUUID()}`;
    await mkdir(folder, { recursive: true });
    const create = (payload: object) =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/libraries',
        headers: authHeader(ctx.adminToken),
        payload: { name: `Newspapers ${randomUUID()}`, icon: 'ScrollText', folders: [folder], contentType: 'newspapers', ...payload },
      });

    expect((await create({ organizationMode: 'book_per_folder' })).statusCode).toBe(400);
    const created = await create({});

    expect(created.statusCode, created.body).toBe(201);
    const library = created.json() as { id: number };
    expect(library).toMatchObject({
      contentType: 'newspapers',
      organizationMode: 'book_per_file',
      coverAspectRatio: '2/3',
      fileNamingPattern: DEFAULT_NEWSPAPER_FILE_PATTERN,
    });
    const changed = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/libraries/${library.id}`,
      headers: authHeader(ctx.adminToken),
      payload: { contentType: 'magazines' },
    });
    expect(changed.statusCode, changed.body).toBe(400);
  });

  it('scans the day-named files of one paper into one title ordered by day', async () => {
    const library = await libraryOf('newspapers');
    const paper = `The Courier ${lettersOnly()}`;
    const short = paper.replace('The ', '').replace(/ /g, '');
    const files: Array<[path: string, label: string]> = [
      [join(paper, '2025', '11', `${paper} - 2025-11-08.pdf`), '8 November 2025'],
      [join(paper, `${short}_20251107.pdf`), '7 November 2025'],
      [join(paper, '2025', '11', '06.pdf'), '6 November 2025'],
      [join(paper, '2025', '1105.pdf'), '5 November 2025'],
      [join(paper, `${paper} 04-11-2025.pdf`), '4 November 2025'],
      [join(paper, `${paper} - 2024-03.pdf`), 'March 2024'],
    ];
    for (const [path] of files) await createPdfFixture(library.folderPath, path, 'Front page');

    await triggerAndWaitForLibraryScan(ctx, library.libraryId);

    const monthDay = await locateBookFileByRelPath(ctx, library.libraryId, files[3]![0]);
    const issue = await detail(monthDay.bookId);
    expect(issue).toMatchObject({
      title: `${paper} - 5 November 2025`,
      seriesName: paper,
      seriesIndex: '2025.1105',
      publishedDate: '2025-11-05',
      magazineIssue: { issueDate: '2025-11-05', precision: 'day', issueNumber: null, label: '5 November 2025', source: 'path' },
    });
    const seriesId = issue.seriesId!;

    const oldestFirst = await seriesBooks(seriesId, 'page=0&size=50&sort=seriesIndex&order=asc&withIssueYears=true&withIssueMonths=true');
    expect(labels(oldestFirst)).toEqual(files.map(([, label]) => label).reverse());
    expect(oldestFirst.seriesInfo).toMatchObject({ name: paper, bookCount: files.length, isMagazine: true, isNewspaper: true });
    // A handful of issues lists whole, under year headings, the way a magazine does.
    expect(oldestFirst.issueMonths).toBeUndefined();
    expect(oldestFirst.issuePeriod).toBeUndefined();
    expect(oldestFirst.issueYears?.map((run) => run.year)).toEqual([2024, 2025]);

    const asOpened = await seriesBooks(seriesId, 'page=0&size=50');
    expect(asOpened.order).toBe('desc');
    expect(labels(asOpened)[0]).toBe('8 November 2025');

    const gaps = await ctx.app.inject({ method: 'GET', url: `/api/v1/series/${seriesId}/issue-gaps`, headers: authHeader(ctx.adminToken) });
    expect(gaps.statusCode, gaps.body).toBe(200);
    // Five days in a row: nothing between them to miss.
    expect((gaps.json() as MagazineIssueGapsResponse).issueGaps).toEqual({ count: 0, gaps: [] });
  });

  it("scans one day's files as the paper, its editions and its supplements, in that order", async () => {
    const library = await libraryOf('newspapers');
    const paper = `The Courier ${lettersOnly()}`;
    const inMonth = (name: string) => join(paper, '2025', '11', `${paper} - ${name}.pdf`);
    // By path, and so by the order a scan adds them, the day's paper comes after its editions.
    const day = ['2025-11-08 - Business', '2025-11-08 - Evening Edition', '2025-11-08 - Sport', '2025-11-08'].map(inMonth);
    for (const path of [...day, inMonth('2025-11-07'), inMonth('2025-11-10')]) await createPdfFixture(library.folderPath, path, 'Front page');

    await triggerAndWaitForLibraryScan(ctx, library.libraryId);

    const sport = await detail((await locateBookFileByRelPath(ctx, library.libraryId, day[2]!)).bookId);
    expect(sport).toMatchObject({
      title: `${paper} - 8 November 2025 \u00b7 Sport`,
      seriesName: paper,
      seriesIndex: '2025.1108',
      magazineIssue: { issueDate: '2025-11-08', precision: 'day', kind: 'supplement', issueEdition: 'Sport', label: '8 November 2025 \u00b7 Sport' },
    });
    const evening = await detail((await locateBookFileByRelPath(ctx, library.libraryId, day[1]!)).bookId);
    expect(evening.magazineIssue).toMatchObject({ kind: 'regular', issueEdition: 'Evening Edition' });
    const plain = await detail((await locateBookFileByRelPath(ctx, library.libraryId, day[3]!)).bookId);
    expect(plain.magazineIssue).toMatchObject({ kind: 'regular', label: '8 November 2025' });
    expect(plain.magazineIssue).not.toHaveProperty('issueEdition');

    const theDay = ['8 November 2025', '8 November 2025 \u00b7 Evening Edition', '8 November 2025 \u00b7 Business', '8 November 2025 \u00b7 Sport'];
    const oldestFirst = await seriesBooks(sport.seriesId!, 'page=0&size=50&sort=seriesIndex&order=asc');
    expect(labels(oldestFirst)).toEqual(['7 November 2025', ...theDay, '10 November 2025']);
    // Newest first, the paper still leads its day.
    const newestFirst = await seriesBooks(sport.seriesId!, 'page=0&size=50&sort=seriesIndex&order=desc');
    expect(labels(newestFirst)).toEqual(['10 November 2025', ...theDay, '7 November 2025']);
    // The title's card stacks its covers in that order too.
    const newestIds = newestFirst.items.map((item) => item.id);
    await ctx.db.update(schema.bookMetadata).set({ coverSource: 'custom' }).where(inArray(schema.bookMetadata.bookId, newestIds));
    const cards = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/series?libraryId=${library.libraryId}&page=0&size=50`,
      headers: authHeader(ctx.adminToken),
    });
    expect(cards.statusCode, cards.body).toBe(200);
    expect((cards.json() as SeriesPage).items.find((item) => item.id === sport.seriesId)?.coverBookIds).toEqual(newestIds);

    // Reading on from an issue walks its day in the same order, and so does the list of ids "Edit metadata" works from.
    const walked: string[] = [];
    for (let bookId: number | undefined = oldestFirst.items[0]!.id; bookId !== undefined;) {
      const next = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/series/${sport.seriesId}/books/${bookId}/next`,
        headers: authHeader(ctx.adminToken),
      });
      expect(next.statusCode, next.body).toBe(200);
      const found = (next.json() as SeriesNextBookResponse).next;
      if (found) walked.push(found.title.slice(paper.length + 3));
      bookId = found?.bookId;
    }
    expect(walked).toEqual([...theDay, '10 November 2025']);
    const ids = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/series/${sport.seriesId}/book-ids?sort=seriesIndex&order=desc&libraryId=${library.libraryId}`,
      headers: authHeader(ctx.adminToken),
    });
    expect(ids.statusCode, ids.body).toBe(200);
    expect(ids.json() as SeriesBookIdsResponse).toEqual({ bookIds: newestIds, libraryIds: newestIds.map(() => library.libraryId) });
    const stranger = await createUserAndLogin(ctx);
    const hidden = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/series/${sport.seriesId}/book-ids`,
      headers: authHeader(stranger.accessToken),
    });
    expect(hidden.statusCode, hidden.body).toBe(404);

    const edit = (bookId: number, issueEdition: string | null) =>
      ctx.app.inject({
        method: 'PUT',
        url: `/api/v1/books/${bookId}/magazine-issue`,
        headers: authHeader(ctx.adminToken),
        payload: { issueDate: '2025-11-08', precision: 'day', issueNumber: null, issueVolume: null, kind: 'supplement', label: null, issueEdition },
      });
    const renamed = await edit(sport.id, 'Racing');
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect((renamed.json() as BookDetail).magazineIssue).toMatchObject({
      issueEdition: 'Racing',
      kind: 'supplement',
      label: '8 November 2025 \u00b7 Racing',
      source: 'manual',
    });
    expect(labels(await seriesBooks(sport.seriesId!, 'page=0&size=50&sort=seriesIndex&order=asc')).slice(1, 5)).toEqual([
      '8 November 2025',
      '8 November 2025 \u00b7 Evening Edition',
      '8 November 2025 \u00b7 Business',
      '8 November 2025 \u00b7 Racing',
    ]);
    expect((await edit(sport.id, 'Sport / Racing')).statusCode).toBe(400);

    const magazines = await libraryOf('magazines');
    await createPdfFixture(magazines.folderPath, join('Wired', 'Wired - 2025-11-08 - Sport.pdf'), 'Cover');
    await triggerAndWaitForLibraryScan(ctx, magazines.libraryId);
    const magazineIssue = await detail(
      (await locateBookFileByRelPath(ctx, magazines.libraryId, join('Wired', 'Wired - 2025-11-08 - Sport.pdf'))).bookId,
    );
    expect(magazineIssue.magazineIssue).toMatchObject({ kind: 'regular', label: '8 November 2025' });
    expect(magazineIssue.magazineIssue).not.toHaveProperty('issueEdition');
    expect((await edit(magazineIssue.id, 'Sport')).statusCode).toBe(400);
  });

  it("dates six-digit names once the title's other names say which pair is the year, earlier files included", async () => {
    const library = await libraryOf('newspapers');
    const paper = `Courier ${lettersOnly()}`;
    const file = (digits: string) => join(paper, `${paper.replace(' ', '')}_${digits}.pdf`);
    const dateOf = async (digits: string) =>
      (await detail((await locateBookFileByRelPath(ctx, library.libraryId, file(digits))).bookId)).magazineIssue?.issueDate ?? null;

    for (const digits of ['251103', '251104', '251105']) await createPdfFixture(library.folderPath, file(digits), 'Front page');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    // Three names could as well be 25 November of 2003, 2004 and 2005.
    expect(await dateOf('251103')).toBeNull();

    for (const digits of ['251106', '251107']) await createPdfFixture(library.folderPath, file(digits), 'Front page');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);

    expect(await dateOf('251107')).toBe('2025-11-07');
    expect(await dateOf('251103')).toBe('2025-11-03');
    const first = await detail((await locateBookFileByRelPath(ctx, library.libraryId, file('251103'))).bookId);
    expect(first).toMatchObject({ title: `${paper} - 3 November 2025`, seriesIndex: '2025.1103' });
    expect(labels(await seriesBooks(first.seriesId!, 'page=0&size=50&sort=seriesIndex&order=asc'))).toEqual([
      '3 November 2025',
      '4 November 2025',
      '5 November 2025',
      '6 November 2025',
      '7 November 2025',
    ]);
  });

  it("has a title's files take the kind set by hand for their edition, at once and when added later", async () => {
    const library = await libraryOf('newspapers');
    const paper = `Tageblatt ${lettersOnly()}`;
    const file = (name: string) => join(paper, `${paper} - ${name}.pdf`);
    const issueOf = async (name: string) => (await detail((await locateBookFileByRelPath(ctx, library.libraryId, file(name))).bookId)).magazineIssue!;
    for (const name of ['2025-11-07 - Heimat', '2025-11-08 - Heimat', '2025-11-08 - Late Edition', '2025-11-08']) {
      await createPdfFixture(library.folderPath, file(name), 'Front page');
    }
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);

    // Nothing in the word says a section, so it reads as an edition of the paper.
    expect(await issueOf('2025-11-08 - Heimat')).toMatchObject({ kind: 'regular', issueEdition: 'Heimat' });
    const taught = await detail((await locateBookFileByRelPath(ctx, library.libraryId, file('2025-11-07 - Heimat'))).bookId);
    const theDay = async () =>
      labels(await seriesBooks(taught.seriesId!, 'page=0&size=50&sort=seriesIndex&order=asc'))
        .filter((label) => label?.startsWith('8 November'))
        .map((label) => label!.slice('8 November 2025'.length));
    expect(await theDay()).toEqual(['', ' \u00b7 Heimat', ' \u00b7 Late Edition']);

    const edited = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/books/${taught.id}/magazine-issue`,
      headers: authHeader(ctx.adminToken),
      payload: {
        issueDate: '2025-11-07',
        precision: 'day',
        issueNumber: null,
        issueVolume: null,
        kind: 'supplement',
        label: null,
        issueEdition: 'Heimat',
      },
    });
    expect(edited.statusCode, edited.body).toBe(200);

    // The other day's file of that section follows, still as read from its name, and moves behind the editions.
    expect(await issueOf('2025-11-08 - Heimat')).toMatchObject({ kind: 'supplement', source: 'path' });
    expect(await issueOf('2025-11-08 - Late Edition')).toMatchObject({ kind: 'regular' });
    expect(await issueOf('2025-11-08')).toMatchObject({ kind: 'regular' });
    expect(await theDay()).toEqual(['', ' \u00b7 Late Edition', ' \u00b7 Heimat']);

    await createPdfFixture(library.folderPath, file('2025-11-10 - Heimat'), 'Front page');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    expect(await issueOf('2025-11-10 - Heimat')).toMatchObject({ kind: 'supplement', issueEdition: 'Heimat', source: 'path' });

    // Taking the edit back takes back what the title learned from it.
    const reset = await ctx.app.inject({ method: 'DELETE', url: `/api/v1/books/${taught.id}/magazine-issue`, headers: authHeader(ctx.adminToken) });
    expect(reset.statusCode, reset.body).toBe(200);
    expect(await issueOf('2025-11-07 - Heimat')).toMatchObject({ kind: 'regular', source: 'path' });
    expect(await issueOf('2025-11-08 - Heimat')).toMatchObject({ kind: 'regular' });
    expect(await issueOf('2025-11-10 - Heimat')).toMatchObject({ kind: 'regular' });
  });

  it('asks which pair is the year of six-digit names left open, and dates the title by the answer', async () => {
    const library = await libraryOf('newspapers');
    const paper = `Post ${lettersOnly()}`;
    const fileName = (digits: string) => `${paper.replace(' ', '')}_${digits}.pdf`;
    const file = (digits: string) => join(paper, fileName(digits));
    const issueOf = async (digits: string) =>
      (await detail((await locateBookFileByRelPath(ctx, library.libraryId, file(digits))).bookId)).magazineIssue;
    for (const digits of ['251103', '251104', '251105']) await createPdfFixture(library.folderPath, file(digits), 'Front page');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);

    const first = await detail((await locateBookFileByRelPath(ctx, library.libraryId, file('251103'))).bookId);
    const openDays = async (token = ctx.adminToken) =>
      ctx.app.inject({
        method: 'GET',
        url: `/api/v1/magazine-issues/open-days?seriesId=${first.seriesId}&libraryId=${library.libraryId}`,
        headers: authHeader(token),
      });
    const open = await openDays();
    expect(open.statusCode, open.body).toBe(200);
    const asked = open.json() as OpenIssueDaysResponse;
    expect(asked.count).toBe(3);
    const digits = asked.example!.fileName.slice(-10, -4);
    expect(asked.example).toMatchObject({
      fileName: fileName(digits),
      days: { 'year-first': `2025-11-${digits.slice(4)}`, 'year-last': `20${digits.slice(4)}-11-25` },
    });

    const pick = (bookId: number, order: string, token = ctx.adminToken) =>
      ctx.app.inject({ method: 'POST', url: `/api/v1/books/${bookId}/magazine-issue/day-order`, headers: authHeader(token), payload: { order } });
    const stranger = await createUserAndLogin(ctx);
    expect((await pick(asked.example!.bookId, 'year-first', stranger.accessToken)).statusCode).toBeGreaterThanOrEqual(403);
    expect((await pick(asked.example!.bookId, 'month-first')).statusCode).toBe(400);
    expect((await issueOf('251103'))?.issueDate ?? null).toBeNull();

    const picked = await pick(asked.example!.bookId, 'year-first');
    expect(picked.statusCode, picked.body).toBe(200);
    expect(picked.json()).toEqual({ reread: 2, continuing: false });

    for (const day of ['251103', '251104', '251105']) {
      expect(await issueOf(day)).toMatchObject({
        issueDate: `2025-11-${day.slice(4)}`,
        precision: 'day',
        source: day === digits ? 'manual' : 'path',
      });
    }
    expect(labels(await seriesBooks(first.seriesId!, 'page=0&size=50&sort=seriesIndex&order=asc'))).toEqual([
      '3 November 2025',
      '4 November 2025',
      '5 November 2025',
    ]);
    expect((await openDays()).json()).toEqual({ count: 0, example: null, continuing: false });
    // The file the answer was given for is titled like the files that followed it.
    expect((await detail(asked.example!.bookId)).title).toBe(`${paper} - ${Number(digits.slice(4))} November 2025`);

    // A file added later reads by the same answer.
    await createPdfFixture(library.folderPath, file('251110'), 'Front page');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    expect(await issueOf('251110')).toMatchObject({ issueDate: '2025-11-10', source: 'path' });

    // The library's preview reads its names as its scans do, by the answer. Folders of a library still to be made have none.
    const previewedDays = async (payload: object) => {
      const response = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/libraries/magazine-issues/preview',
        headers: authHeader(ctx.adminToken),
        payload: { paths: [library.folderPath], contentType: 'newspapers', ...payload },
      });
      expect(response.statusCode, response.body).toBe(200);
      return (response.json() as MagazineIssuePreview).samples.map((sample) => sample.issue.issueDate).sort();
    };
    expect(await previewedDays({ libraryId: library.libraryId })).toEqual(['2025-11-03', '2025-11-04', '2025-11-05', '2025-11-10']);
    expect(await previewedDays({})).toEqual([null, null, null, null]);

    // Taking the answer back leaves the names open again, for every file that followed it.
    const reset = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/books/${asked.example!.bookId}/magazine-issue`,
      headers: authHeader(ctx.adminToken),
    });
    expect(reset.statusCode, reset.body).toBe(200);
    for (const day of ['251103', '251104', '251105', '251110']) {
      const open = await detail((await locateBookFileByRelPath(ctx, library.libraryId, file(day))).bookId);
      expect(open.magazineIssue?.issueDate ?? null).toBeNull();
      // Without a day it is again what its file says it is, at no place in the run, for the file the answer was given on too.
      expect(open).toMatchObject({ title: 'Front page', seriesIndex: null, publishedDate: null, publishedYear: null });
    }
    expect(((await openDays()).json() as OpenIssueDaysResponse).count).toBe(4);
    expect((await pick(asked.example!.bookId, 'year-last')).json()).toEqual({ reread: 3, continuing: false });
    expect(await issueOf('251110')).toMatchObject({ issueDate: '2010-11-25', source: digits === '251110' ? 'manual' : 'path' });

    const magazines = await libraryOf('magazines');
    await createPdfFixture(magazines.folderPath, join('Wired', 'Wired_251103.pdf'), 'Cover');
    await triggerAndWaitForLibraryScan(ctx, magazines.libraryId);
    const magazine = await locateBookFileByRelPath(ctx, magazines.libraryId, join('Wired', 'Wired_251103.pdf'));
    expect((await pick(magazine.bookId, 'year-first')).statusCode).toBe(400);
  });

  it('keeps the kind a title learned for an edition when the year of its six-digit names is answered on a file of that edition', async () => {
    const library = await libraryOf('newspapers');
    const paper = `Kurier ${lettersOnly()}`;
    const dated = (name: string) => join(paper, `${paper} - ${name}.pdf`);
    const digits = (name: string) => join(paper, `${paper.replace(' ', '')}_${name}.pdf`);
    const issueOf = async (path: string) => (await detail((await locateBookFileByRelPath(ctx, library.libraryId, path)).bookId)).magazineIssue;
    for (const path of [dated('2025-11-07 - Heimat'), dated('2025-11-08 - Heimat'), digits('251103 Heimat'), digits('251104'), digits('251105')]) {
      await createPdfFixture(library.folderPath, path, 'Front page');
    }
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);

    const taught = await locateBookFileByRelPath(ctx, library.libraryId, dated('2025-11-07 - Heimat'));
    const edited = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/books/${taught.bookId}/magazine-issue`,
      headers: authHeader(ctx.adminToken),
      payload: {
        issueDate: '2025-11-07',
        precision: 'day',
        issueNumber: null,
        issueVolume: null,
        kind: 'supplement',
        label: null,
        issueEdition: 'Heimat',
      },
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(await issueOf(dated('2025-11-08 - Heimat'))).toMatchObject({ kind: 'supplement', source: 'path' });
    expect((await issueOf(digits('251103 Heimat')))?.issueDate ?? null).toBeNull();

    const asked = await locateBookFileByRelPath(ctx, library.libraryId, digits('251103 Heimat'));
    const picked = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/books/${asked.bookId}/magazine-issue/day-order`,
      headers: authHeader(ctx.adminToken),
      payload: { order: 'year-first' },
    });
    expect(picked.statusCode, picked.body).toBe(200);

    // The answer is the title's newest hand edit, and a file of the section: it must not teach the section another kind.
    expect(await issueOf(digits('251103 Heimat'))).toMatchObject({
      issueDate: '2025-11-03',
      kind: 'supplement',
      issueEdition: 'Heimat',
      source: 'manual',
    });
    expect(await issueOf(digits('251104'))).toMatchObject({ issueDate: '2025-11-04', kind: 'regular', source: 'path' });
    expect(await issueOf(dated('2025-11-08 - Heimat'))).toMatchObject({ kind: 'supplement', source: 'path' });
  });

  it('keeps to what one hand edit taught a title, however many edits elsewhere came after it', async () => {
    const library = await libraryOf('newspapers');
    const paper = `Anzeiger ${lettersOnly()}`;
    const digits = (name: string) => join(paper, `${paper.replace(' ', '')}_${name}.pdf`);
    const other = `Bote ${lettersOnly()} - 2025-11-03.pdf`;
    for (const path of [digits('251103'), digits('251104'), join('Bote', other)]) await createPdfFixture(library.folderPath, path, 'Front page');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    const picked = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/books/${(await locateBookFileByRelPath(ctx, library.libraryId, digits('251103'))).bookId}/magazine-issue/day-order`,
      headers: authHeader(ctx.adminToken),
      payload: { order: 'year-first' },
    });
    expect(picked.statusCode, picked.body).toBe(200);

    // Later edits of another paper's files, as dates accepted from covers leave them: more than were once read of a library.
    const later = 5_001;
    const books = await ctx.db
      .insert(schema.books)
      .values(
        Array.from({ length: later }, () => ({
          libraryId: library.libraryId,
          libraryFolderId: library.libraryFolderId,
          folderPath: `${library.folderPath}/${randomUUID()}`,
          status: 'present' as const,
        })),
      )
      .returning({ id: schema.books.id });
    await ctx.db.insert(schema.bookFiles).values(
      books.map(({ id }, index) => {
        const relPath = `Bote/Bote - scan ${String(index).padStart(4, '0')}.pdf`;
        return {
          bookId: id,
          libraryFolderId: library.libraryFolderId,
          absolutePath: `${library.folderPath}/${relPath}`,
          relPath,
          ino: BigInt((inoSequence += 1)),
          sizeBytes: 2048,
          format: 'pdf' as const,
          role: 'content' as const,
        };
      }),
    );
    await ctx.db.execute(sql`
      update books set primary_file_id = book_files.id from book_files
      where book_files.book_id = books.id and books.library_id = ${library.libraryId} and books.primary_file_id is null
    `);
    await ctx.db.insert(schema.magazineMetadata).values(
      books.map(({ id }) => ({
        bookId: id,
        issueDate: '2025-11-05',
        issueDatePrecision: 'day' as const,
        source: 'manual' as const,
        updatedAt: new Date(Date.now() + DAY_MS),
      })),
    );
    // An edit through the app has the library's edits read again.
    const edited = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/books/${(await locateBookFileByRelPath(ctx, library.libraryId, join('Bote', other))).bookId}/magazine-issue`,
      headers: authHeader(ctx.adminToken),
      payload: { issueDate: '2025-11-03', precision: 'day', issueNumber: null, issueVolume: null, kind: 'special', label: null },
    });
    expect(edited.statusCode, edited.body).toBe(200);

    await createPdfFixture(library.folderPath, digits('251110'), 'Front page');
    const added = join(library.folderPath, digits('251110'));
    const previewed = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/libraries/magazine-issues/preview',
      headers: authHeader(ctx.adminToken),
      payload: { paths: [library.folderPath], contentType: 'newspapers', libraryId: library.libraryId },
    });
    expect(previewed.statusCode, previewed.body).toBe(200);
    const sample = (previewed.json() as MagazineIssuePreview).samples.filter(({ relativePath }) => added.replace(/\\/g, '/').endsWith(relativePath));
    expect(sample.map(({ issue }) => issue.issueDate)).toEqual(['2025-11-10']);
  });

  it('does not name a day the paper skips in every year of its run, and names one it skipped once', async () => {
    const gapsOf = async (firstDay: string, days: number) => {
      const { seriesId } = await seedDailyRun(await libraryOf('newspapers'), firstDay, days);
      const members = await ctx.db
        .select({ bookId: schema.bookSeriesMemberships.bookId })
        .from(schema.bookSeriesMemberships)
        .where(eq(schema.bookSeriesMemberships.seriesId, seriesId));
      await ctx.db.delete(schema.magazineMetadata).where(
        and(
          inArray(
            schema.magazineMetadata.bookId,
            members.map(({ bookId }) => bookId),
          ),
          sql`(to_char(${schema.magazineMetadata.issueDate}, 'MM-DD') = '12-25' or ${schema.magazineMetadata.issueDate} = '2024-03-12')`,
        ),
      );
      const response = await ctx.app.inject({ method: 'GET', url: `/api/v1/series/${seriesId}/issue-gaps`, headers: authHeader(ctx.adminToken) });
      expect(response.statusCode, response.body).toBe(200);
      return (response.json() as MagazineIssueGapsResponse).issueGaps;
    };

    // Three Christmas Days without a paper are the paper's habit. One day in March is a missing file.
    expect(await gapsOf('2022-11-01', 1_000)).toEqual({
      count: 1,
      gaps: [{ year: 2024, count: 1, firstLabel: '12 March 2024', lastLabel: '12 March 2024' }],
    });
    // A run that has seen one Christmas cannot tell.
    expect(await gapsOf('2023-11-01', 150)).toEqual({
      count: 2,
      gaps: [
        { year: 2023, count: 1, firstLabel: '25 December 2023', lastLabel: '25 December 2023' },
        { year: 2024, count: 1, firstLabel: '12 March 2024', lastLabel: '12 March 2024' },
      ],
    });
  });

  it("names a daily's missing day and none of the Sundays it never comes out on, which a magazine library would", async () => {
    const gapsOf = async (contentType: LibraryContentType) => {
      // Twelve weeks from Monday 6 January 2025, then without its Sundays and Wednesday 12 February.
      const { seriesId } = await seedDailyRun(await libraryOf(contentType), '2025-01-06', 84);
      const members = await ctx.db
        .select({ bookId: schema.bookSeriesMemberships.bookId })
        .from(schema.bookSeriesMemberships)
        .where(eq(schema.bookSeriesMemberships.seriesId, seriesId));
      await ctx.db.delete(schema.magazineMetadata).where(
        and(
          inArray(
            schema.magazineMetadata.bookId,
            members.map(({ bookId }) => bookId),
          ),
          sql`(extract(dow from ${schema.magazineMetadata.issueDate}) = 0 or ${schema.magazineMetadata.issueDate} = '2025-02-12')`,
        ),
      );
      const response = await ctx.app.inject({ method: 'GET', url: `/api/v1/series/${seriesId}/issue-gaps`, headers: authHeader(ctx.adminToken) });
      expect(response.statusCode, response.body).toBe(200);
      return (response.json() as MagazineIssueGapsResponse).issueGaps;
    };

    expect(await gapsOf('newspapers')).toEqual({
      count: 1,
      gaps: [{ year: 2025, count: 1, firstLabel: '12 February 2025', lastLabel: '12 February 2025' }],
    });
    expect((await gapsOf('magazines'))!.count).toBeGreaterThan(10);
  });

  it("takes the library's own words for its sections, in every title, for files it has and files it gets", async () => {
    const library = await libraryOf('newspapers');
    await ctx.db
      .update(schema.libraries)
      .set({ fileNamingPattern: DEFAULT_NEWSPAPER_FILE_PATTERN })
      .where(eq(schema.libraries.id, library.libraryId));
    const papers = [`Bote ${lettersOnly()}`, `Kurier ${lettersOnly()}`];
    const file = (paper: string, name: string) => join(paper, `${paper} - ${name}.pdf`);
    const issueOf = async (paper: string, name: string) =>
      (await detail((await locateBookFileByRelPath(ctx, library.libraryId, file(paper, name))).bookId)).magazineIssue!;
    for (const paper of papers) {
      for (const name of ['2025-11-08', '2025-11-08 - Heimat', '2025-11-08 - Late Edition'])
        await createPdfFixture(library.folderPath, file(paper, name), 'Front page');
    }
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    for (const paper of papers) expect(await issueOf(paper, '2025-11-08 - Heimat')).toMatchObject({ kind: 'regular', issueEdition: 'Heimat' });

    const save = async (newspaperSectionWords: unknown) =>
      ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/libraries/${library.libraryId}`,
        headers: authHeader(ctx.adminToken),
        payload: { newspaperSectionWords },
      });
    expect((await save('Heimat')).statusCode).toBe(400);
    const saved = await save(['Heimat', 'HEIMAT', ' Vie pratique ']);
    expect(saved.statusCode, saved.body).toBe(200);
    expect((saved.json() as { newspaperSectionWords: string[] }).newspaperSectionWords).toEqual(['Heimat', 'Vie pratique']);

    for (const paper of papers) {
      await expect.poll(async () => (await issueOf(paper, '2025-11-08 - Heimat')).kind, { timeout: 10_000 }).toBe('supplement');
      expect(await issueOf(paper, '2025-11-08 - Late Edition')).toMatchObject({ kind: 'regular' });
    }
    // The file is named by its section alone, which the library's words read back as a supplement.
    const renames = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/libraries/${library.libraryId}/bulk-rename/preview?page=1&pageSize=50&search=Heimat`,
      headers: authHeader(ctx.adminToken),
    });
    expect(renames.statusCode, renames.body).toBe(200);
    const renamed = (renames.json() as BulkRenamePreviewPage).items.map(({ newPath }) => newPath?.replace(/\\/g, '/').split(' - ').at(-1));
    expect(renamed).toEqual(['2025-11-08 Heimat.pdf', '2025-11-08 Heimat.pdf']);
    await createPdfFixture(library.folderPath, file(papers[0]!, '2025-11-09 - Vie Pratique'), 'Front page');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    expect(await issueOf(papers[0]!, '2025-11-09 - Vie Pratique')).toMatchObject({ kind: 'supplement', source: 'path' });

    // A list without the word gives its files back to the paper.
    expect((await save(['Vie pratique'])).statusCode).toBe(200);
    for (const paper of papers)
      await expect.poll(async () => (await issueOf(paper, '2025-11-08 - Heimat')).kind, { timeout: 10_000 }).toBe('regular');
    expect(await issueOf(papers[0]!, '2025-11-09 - Vie Pratique')).toMatchObject({ kind: 'supplement' });

    // Another kind of library keeps none.
    const magazines = await libraryOf('magazines');
    const refused = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/libraries/${magazines.libraryId}`,
      headers: authHeader(ctx.adminToken),
      payload: { name: `Magazines ${lettersOnly()}`, newspaperSectionWords: ['Heimat'] },
    });
    expect(refused.statusCode, refused.body).toBe(200);
    expect((refused.json() as { newspaperSectionWords: string[] }).newspaperSectionWords).toEqual([]);
  });

  it('takes the day back from a file that names none any more, damaged or of a renamed series', async () => {
    const library = await libraryOf('newspapers');
    const paper = `Anzeiger ${lettersOnly()}`;
    const renamed = `Anzeiger ${lettersOnly()}`;
    const file = (name: string) => join(paper, `${paper} - ${name}.pdf`);
    for (const name of ['2025-11-12', '251103']) await createPdfFixture(library.folderPath, file(name), 'Front page');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    const bookOf = async (name: string) => (await locateBookFileByRelPath(ctx, library.libraryId, file(name))).bookId;
    const request = (method: 'PATCH' | 'POST' | 'DELETE', url: string, payload?: object) =>
      ctx.app.inject({ method, url: `/api/v1/books/${url}`, headers: authHeader(ctx.adminToken), payload });

    const damaged = await bookOf('2025-11-12');
    expect(await detail(damaged)).toMatchObject({ title: `${paper} - 12 November 2025`, seriesIndex: '2025.1112', publishedDate: '2025-11-12' });
    // A file whose content changes as it moves is taken for a new one, so it is damaged where it lies first.
    await writeFile(join(library.folderPath, file('2025-11-12')), 'not a PDF at all');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    await rename(join(library.folderPath, file('2025-11-12')), join(library.folderPath, file('torn')));
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    expect(await bookOf('torn')).toBe(damaged);
    expect(await detail(damaged)).toMatchObject({ title: `${paper} - torn`, seriesIndex: null, publishedDate: null, publishedYear: null });

    const undated = await bookOf('251103');
    const { title: ownTitle, magazineIssue: unread } = await detail(undated);
    expect(unread?.issueDate ?? null).toBeNull();
    const series = await request('PATCH', `${undated}/metadata`, { seriesName: renamed });
    expect(series.statusCode, series.body).toBe(200);
    const dated = await request('POST', `${undated}/magazine-issue/day-order`, { order: 'year-first' });
    expect(dated.statusCode, dated.body).toBe(200);
    expect(await detail(undated)).toMatchObject({ title: `${renamed} - 3 November 2025`, seriesIndex: '2025.1103', publishedDate: '2025-11-03' });
    const reset = await request('DELETE', `${undated}/magazine-issue`);
    expect(reset.statusCode, reset.body).toBeLessThan(300);
    expect(await detail(undated)).toMatchObject({ title: ownTitle, seriesIndex: null, publishedDate: null });
  });

  it('previews names by the defaults of the kind of library being made', async () => {
    const folder = `${ctx.fixture.booksPath}/newspapers-preview-${randomUUID()}`;
    await mkdir(`${folder}/The Courier/2025`, { recursive: true });
    await writeFile(`${folder}/The Courier/2025/1108.pdf`, '');
    const preview = (payload: object) =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/libraries/magazine-issues/preview',
        headers: authHeader(ctx.adminToken),
        payload: { paths: [folder], ...payload },
      });

    const asNewspaper = await preview({ contentType: 'newspapers' });
    const asMagazine = await preview({});

    expect(asNewspaper.statusCode, asNewspaper.body).toBe(200);
    expect((asNewspaper.json() as MagazineIssuePreview).samples).toEqual([
      expect.objectContaining({
        relativePath: 'The Courier/2025/1108.pdf',
        issue: expect.objectContaining({ magazineName: 'The Courier', issueDate: '2025-11-08', precision: 'day', label: '8 November 2025' }),
      }),
    ]);
    // In a magazine library four digits below a year are an issue number, as they always were.
    expect((asMagazine.json() as MagazineIssuePreview).samples).toEqual([
      expect.objectContaining({ issue: expect.objectContaining({ magazineName: 'The Courier', issueNumber: '1108', precision: 'year' }) }),
    ]);
    expect((await preview({ contentType: 'books' })).statusCode).toBe(400);
  });

  it('lists a long run one month at a time, with the months it holds, for those who ask', async () => {
    const library = await libraryOf('newspapers');
    // 1 November 2024 to 28 February 2025, and three files whose names gave no date.
    const days = 30 + 31 + 31 + 28;
    const { seriesId } = await seedDailyRun(library, '2024-11-01', days, 3);
    expect(days + 3).toBeGreaterThan(NEWSPAPER_MONTH_PAGING_MIN_ISSUES);

    const opened = await seriesBooks(seriesId, 'page=0&size=50&sort=seriesIndex&withIssueYears=true&withIssueMonths=true');

    expect(opened.issueMonths).toEqual({
      months: [
        { year: 2024, month: 11, count: 30 },
        { year: 2024, month: 12, count: 31 },
        { year: 2025, month: 1, count: 31 },
        { year: 2025, month: 2, count: 28 },
      ],
      undated: 3,
    });
    expect(opened).toMatchObject({ issuePeriod: '2025-02', total: 28, order: 'desc' });
    expect(opened.seriesInfo).toMatchObject({ bookCount: days + 3, isMagazine: true, isNewspaper: true });
    expect(opened.issueYears).toBeUndefined();
    expect(labels(opened)).toHaveLength(28);
    expect(labels(opened).slice(0, 2)).toEqual(['28 February 2025', '27 February 2025']);
    expect(labels(opened).at(-1)).toBe('1 February 2025');

    const december = await seriesBooks(seriesId, 'page=0&size=20&sort=seriesIndex&order=asc&withIssueMonths=true&issuePeriod=2024-12');
    expect(december).toMatchObject({ issuePeriod: '2024-12', total: 31 });
    expect(december.issueMonths?.months).toHaveLength(4);
    expect(labels(december).slice(0, 2)).toEqual(['1 December 2024', '2 December 2024']);
    const decemberRest = await seriesBooks(seriesId, 'page=1&size=20&sort=seriesIndex&order=asc&issuePeriod=2024-12');
    expect(decemberRest.issueMonths).toBeUndefined();
    expect(labels(decemberRest)).toHaveLength(11);
    expect(labels(decemberRest).at(-1)).toBe('31 December 2024');

    const oldestFirst = await seriesBooks(seriesId, 'page=0&size=50&sort=seriesIndex&order=asc&withIssueMonths=true');
    expect(oldestFirst).toMatchObject({ issuePeriod: '2024-11', total: 30 });
    expect(labels(oldestFirst)[0]).toBe('1 November 2024');

    const undated = await seriesBooks(seriesId, 'page=0&size=50&withIssueMonths=true&issuePeriod=undated');
    expect(undated).toMatchObject({ issuePeriod: 'undated', total: 3 });
    expect(undated.items.every((item) => item.magazineIssue?.issueDate == null)).toBe(true);

    // A client that does not ask for months still pages through the whole run.
    const whole = await seriesBooks(seriesId, 'page=0&size=50&sort=seriesIndex');
    expect(whole.total).toBe(days + 3);
    expect(whole.issueMonths).toBeUndefined();
    expect(whole.issuePeriod).toBeUndefined();

    expect((await listing(seriesId, 'page=0&size=50&issuePeriod=2025-13')).statusCode).toBe(400);
    const stranger = await createUserAndLogin(ctx);
    expect((await listing(seriesId, 'page=0&size=50&withIssueMonths=true', stranger.accessToken)).statusCode).toBe(404);
  });

  it('counts the chapters of a series a newspaper shares with books of another library', async () => {
    const papers = await libraryOf('newspapers');
    const { seriesId, name } = await seedDailyRun(papers, '2025-11-03', 4);
    const comics = await createLibraryWithFolder(ctx, { name: `books-${randomUUID()}` });
    const chapters = ['1', '2', '4'];
    const books = await ctx.db
      .insert(schema.books)
      .values(
        chapters.map(() => ({
          libraryId: comics.libraryId,
          libraryFolderId: comics.libraryFolderId,
          folderPath: `${comics.folderPath}/${randomUUID()}`,
          status: 'present' as const,
        })),
      )
      .returning({ id: schema.books.id });
    await ctx.db.insert(schema.bookMetadata).values(
      chapters.map((chapter, index) => ({
        bookId: books[index]!.id,
        title: `${name} ${chapter}`,
        seriesId,
        seriesName: name,
        seriesIndex: chapter,
        coverSource: 'extracted' as const,
        lockedFields: [],
      })),
    );
    await ctx.db.insert(schema.bookSeriesMemberships).values(
      chapters.map((chapter, index) => ({
        bookId: books[index]!.id,
        seriesId,
        seriesIndex: chapter,
        seriesUnit: 'chapter' as const,
        displayOrder: 0,
      })),
    );

    const shared = (await seriesBooks(seriesId, 'page=0&size=50')).seriesInfo;
    expect(shared).toMatchObject({ bookCount: 7, unitCounts: { volume: 4, chapter: 3, issue: 0 }, chapterGaps: [3] });

    // Listed for the newspaper library alone it is a paper of dated files, each counted as one.
    const paperOnly = (await seriesBooks(seriesId, `page=0&size=50&libraryId=${papers.libraryId}`)).seriesInfo;
    expect(paperOnly).toMatchObject({ bookCount: 4, unitCounts: { volume: 4, chapter: 0, issue: 0 }, chapterGaps: [] });
  });

  it('leaves a magazine with as many issues listing whole under its years', async () => {
    const library = await libraryOf('magazines');
    const days = 125;
    const { seriesId } = await seedDailyRun(library, '2025-01-01', days);

    const opened = await seriesBooks(seriesId, 'page=0&size=50&sort=seriesIndex&withIssueYears=true&withIssueMonths=true');

    expect(opened.total).toBe(days);
    expect(opened.issueMonths).toBeUndefined();
    expect(opened.issuePeriod).toBeUndefined();
    expect(opened.seriesInfo.isMagazine).toBe(true);
    expect(opened.seriesInfo.isNewspaper).toBeUndefined();
    expect(opened.issueYears).toEqual([{ year: 2025, start: 0, count: days }]);
  });
});
