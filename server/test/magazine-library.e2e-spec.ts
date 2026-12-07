import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';

import { eq } from 'drizzle-orm';

import type { BookCard, MagazineIssueGapsResponse, MagazineIssueInput, MagazineIssuePreview, SeriesBooksPage, SeriesPage } from '@bookorbit/types';

import { normalizeMetadataTextKey } from '../src/common/utils/metadata-text-normalize.utils';
import * as schema from '../src/db/schema';
import {
  authHeader,
  closeAuthorizationMatrixE2EContext,
  createAuthorizationMatrixE2EContext,
  createLibraryWithFolder,
  createUserAndLogin,
  type AuthorizationMatrixE2EContext,
  type CreatedLibrary,
  type TestUserSession,
} from './e2e/authorization-matrix/authorization-matrix-harness';

const SCENARIO_TIMEOUT_MS = 60_000;
const ISSUE_KEYS = ['2025.0100', '2025.0200', '2025.0300', '2025.0400', '2025.0500', '2025.0600'];

/** A magazine library collapses each title to one card that shows its newest issues. */
describe('Magazine library (e2e)', { timeout: SCENARIO_TIMEOUT_MS }, () => {
  let ctx!: AuthorizationMatrixE2EContext;
  let admin!: TestUserSession;
  let inoSequence = 980_000;

  async function seedSeries(target: CreatedLibrary, baseName: string, keys = ISSUE_KEYS): Promise<{ seriesId: number; bookIds: number[] }> {
    // Series names are unique across the database, so each run names its own.
    const name = `${baseName} ${randomUUID().slice(0, 8)}`;
    const [series] = await ctx.db
      .insert(schema.bookSeries)
      .values({ name, normalizedName: normalizeMetadataTextKey(name)! })
      .returning({ id: schema.bookSeries.id });
    const seriesId = series!.id;
    const bookIds: number[] = [];
    // Added newest first, so added order cannot stand in for issue order.
    for (const seriesIndex of [...keys].reverse()) {
      const fileName = `${name} ${seriesIndex}.pdf`;
      const [book] = await ctx.db
        .insert(schema.books)
        .values({
          libraryId: target.libraryId,
          libraryFolderId: target.libraryFolderId,
          folderPath: `${target.folderPath}/${randomUUID()}`,
          status: 'present',
        })
        .returning({ id: schema.books.id });
      const bookId = book!.id;
      await ctx.db
        .insert(schema.bookMetadata)
        .values({ bookId, title: fileName, seriesId, seriesName: name, seriesIndex, coverSource: 'extracted', lockedFields: [] });
      inoSequence += 1;
      const [file] = await ctx.db
        .insert(schema.bookFiles)
        .values({
          bookId,
          libraryFolderId: target.libraryFolderId,
          absolutePath: `${target.folderPath}/${name}/${fileName}`,
          relPath: `${name}/${fileName}`,
          ino: BigInt(inoSequence),
          sizeBytes: 2048,
          format: 'pdf',
          role: 'content',
        })
        .returning({ id: schema.bookFiles.id });
      await ctx.db.update(schema.books).set({ primaryFileId: file!.id }).where(eq(schema.books.id, bookId));
      await ctx.db.insert(schema.bookSeriesMemberships).values({ bookId, seriesId, seriesIndex, displayOrder: 0 });
      bookIds.unshift(bookId);
    }
    return { seriesId, bookIds };
  }

  async function collapsedCard(libraryId: number, seriesId: number): Promise<BookCard> {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/libraries/${libraryId}/books`,
      headers: authHeader(admin.accessToken),
      payload: { sort: [{ field: 'title', dir: 'asc' }], collapseSeries: true, pagination: { page: 0, size: 50 } },
    });
    expect(response.statusCode, response.body).toBeLessThan(300);
    const card = (response.json() as { items: BookCard[] }).items.find((item) => item.seriesId === seriesId);
    expect(card?.collapsedSeries).toBeDefined();
    return card!;
  }

  async function browseCoverIds(libraryId: number, seriesId: number): Promise<number[]> {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/series?libraryId=${libraryId}&page=0&size=50`,
      headers: authHeader(admin.accessToken),
    });
    expect(response.statusCode, response.body).toBeLessThan(300);
    const series = (response.json() as SeriesPage).items.find((item) => item.id === seriesId);
    expect(series).toBeDefined();
    return series!.coverBookIds;
  }

  async function seriesBooks(seriesId: number, query: string): Promise<SeriesBooksPage> {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/series/${seriesId}/books?${query}`,
      headers: authHeader(admin.accessToken),
    });
    expect(response.statusCode, response.body).toBeLessThan(300);
    return response.json() as SeriesBooksPage;
  }

  beforeAll(async () => {
    ctx = await createAuthorizationMatrixE2EContext();
    admin = await createUserAndLogin(ctx, { isSuperuser: true });
  });

  afterAll(async () => {
    await closeAuthorizationMatrixE2EContext(ctx);
  });

  it('stacks a collapsed magazine with its newest four issues, latest first', async () => {
    const library = await createLibraryWithFolder(ctx, { name: `magazines-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, library.libraryId));
    const { seriesId, bookIds } = await seedSeries(library, 'Wired');

    const collapsed = (await collapsedCard(library.libraryId, seriesId)).collapsedSeries!;

    expect(collapsed.coverBookIds).toEqual([bookIds[5], bookIds[4], bookIds[3], bookIds[2]]);
    expect(collapsed.latestVolumeBookId).toBe(bookIds[5]);
    expect(Object.keys(collapsed.coverUpdatedAtByBookId ?? {})).toEqual(expect.arrayContaining(collapsed.coverBookIds.map(String)));
  });

  it('keeps a book series stacked from its first volumes', async () => {
    const library = await createLibraryWithFolder(ctx, { name: `books-${randomUUID()}` });
    const { seriesId, bookIds } = await seedSeries(library, 'Dune');

    const collapsed = (await collapsedCard(library.libraryId, seriesId)).collapsedSeries!;

    expect(collapsed.coverBookIds).toEqual(bookIds.slice(0, 4));
  });

  it('gives a magazine its newest issues on the Series browse card, and a book series its first volumes', async () => {
    const magazines = await createLibraryWithFolder(ctx, { name: `magazines-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, magazines.libraryId));
    const magazine = await seedSeries(magazines, 'Byte');
    const books = await createLibraryWithFolder(ctx, { name: `books-${randomUUID()}` });
    const series = await seedSeries(books, 'Foundation');

    expect(await browseCoverIds(magazines.libraryId, magazine.seriesId)).toEqual([...magazine.bookIds].reverse());
    expect(await browseCoverIds(books.libraryId, series.seriesId)).toEqual(series.bookIds);
  });

  it("sends a magazine's year runs over every issue with its first page when asked, in the page's order", async () => {
    const library = await createLibraryWithFolder(ctx, { name: `magazines-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, library.libraryId));
    const keys = ['2024.1100', '2024.1200', '2025.0100', '2025.0150', '2025.0200', '2026.0100'];
    const { seriesId, bookIds } = await seedSeries(library, 'Byte', keys);
    const issueDates = ['2024-11-01', '2024-12-01', '2025-01-01', null, '2025-02-01'];
    await ctx.db.insert(schema.magazineMetadata).values(issueDates.map((issueDate, index) => ({ bookId: bookIds[index]!, issueDate })));
    // The last issue has no magazine row, only a published year.
    await ctx.db.update(schema.bookMetadata).set({ publishedYear: 2026 }).where(eq(schema.bookMetadata.bookId, bookIds[5]!));

    for (const collapse of ['&collapseLinked=true', '']) {
      const first = await seriesBooks(seriesId, `page=0&size=2&order=asc&withIssueYears=true${collapse}`);
      expect(first.items.map((item) => item.id)).toEqual(bookIds.slice(0, 2));
      expect(first.issueYears).toEqual([
        { year: 2024, start: 0, count: 2 },
        { year: 2025, start: 2, count: 3 },
        { year: 2026, start: 5, count: 1 },
      ]);
      expect((await seriesBooks(seriesId, `page=1&size=2&order=asc&withIssueYears=true${collapse}`)).issueYears).toBeUndefined();
    }

    // Naming no direction gets the magazine's own: newest first.
    const newestFirst = await seriesBooks(seriesId, 'page=0&size=2&withIssueYears=true&collapseLinked=true');
    expect(newestFirst.order).toBe('desc');
    expect(newestFirst.items.map((item) => item.id)).toEqual([bookIds[5], bookIds[4]]);
    expect(newestFirst.issueYears?.map((run) => [run.year, run.start, run.count])).toEqual([
      [2026, 0, 1],
      [2025, 1, 3],
      [2024, 4, 2],
    ]);
    expect((await seriesBooks(seriesId, 'page=0&size=2')).issueYears).toBeUndefined();
  });

  it('previews how files in a chosen folder will read as issues, for library managers only', async () => {
    const folder = `${ctx.fixture.booksPath}/magazines-preview-${randomUUID()}`;
    await mkdir(`${folder}/Harvard Business Review`, { recursive: true });
    await writeFile(`${folder}/Harvard Business Review/Harvard_Business_Review_-_NovemberDecember_2026.pdf`, '');
    await writeFile(`${folder}/Harvard Business Review/notes.txt`, '');
    const request = (accessToken: string) =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/libraries/magazine-issues/preview',
        headers: authHeader(accessToken),
        payload: { paths: [folder] },
      });

    const response = await request(admin.accessToken);

    expect(response.statusCode, response.body).toBe(200);
    expect((response.json() as MagazineIssuePreview).samples).toEqual([
      expect.objectContaining({
        relativePath: 'Harvard Business Review/Harvard_Business_Review_-_NovemberDecember_2026.pdf',
        issue: expect.objectContaining({ magazineName: 'Harvard Business Review', label: 'November-December 2026', sortKey: '2026.1100' }),
      }),
    ]);

    const reader = await createUserAndLogin(ctx);
    expect((await request(reader.accessToken)).statusCode).toBe(403);
  });

  it('lets only editors edit an issue, and only in a magazine library', async () => {
    const magazines = await createLibraryWithFolder(ctx, { name: `magazines-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, magazines.libraryId));
    const books = await createLibraryWithFolder(ctx, { name: `books-${randomUUID()}` });
    const [issueId] = (await seedSeries(magazines, 'Locked Monthly', ['2025.0100'])).bookIds;
    const [bookId] = (await seedSeries(books, 'Plain Saga', ['1'])).bookIds;
    const payload: MagazineIssueInput = {
      issueDate: '2025-02-01',
      precision: 'month',
      issueNumber: null,
      issueVolume: null,
      kind: 'regular',
      label: null,
    };
    const edit = (accessToken: string, id: number, body: object = payload) =>
      ctx.app.inject({ method: 'PUT', url: `/api/v1/books/${id}/magazine-issue`, headers: authHeader(accessToken), payload: body });
    const reader = await createUserAndLogin(ctx);

    expect((await edit(reader.accessToken, issueId!)).statusCode).toBe(403);
    expect((await edit(admin.accessToken, bookId!)).statusCode).toBe(400);
    expect((await edit(admin.accessToken, issueId!, { ...payload, issueDate: '2025-02-14' })).statusCode).toBe(400);
    expect((await edit(admin.accessToken, issueId!, { ...payload, kind: 'bonus' })).statusCode).toBe(400);
  });

  it("names a magazine's possible gaps when asked, leaving specials out, and nothing for a book series", async () => {
    const magazines = await createLibraryWithFolder(ctx, { name: `magazines-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, magazines.libraryId));
    const months = ['01', '02', '04', '05', '06', '07'];
    const keys = [...months.map((month) => `2025.${month}00`), '2025.0300'];
    const { seriesId, bookIds } = await seedSeries(magazines, 'Byte', keys);
    // March is a special: it neither fills the hole nor is named in it.
    await ctx.db.insert(schema.magazineMetadata).values(
      keys.map((key, index) => ({
        bookId: bookIds[index]!,
        issueDate: `2025-${key.slice(5, 7)}-01`,
        issueDatePrecision: 'month' as const,
        issueKind: index === 6 ? ('special' as const) : ('regular' as const),
        issueLabel: index === 6 ? 'March 2025 Special' : null,
      })),
    );
    const books = await createLibraryWithFolder(ctx, { name: `books-${randomUUID()}` });
    const series = await seedSeries(books, 'Foundation', ['1', '2', '4']);
    const gaps = async (id: number, token = admin.accessToken) =>
      ctx.app.inject({ method: 'GET', url: `/api/v1/series/${id}/issue-gaps`, headers: authHeader(token) });

    const response = await gaps(seriesId);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ issueGaps: { count: 1, gaps: [{ year: 2025, count: 1, firstLabel: 'March 2025', lastLabel: 'March 2025' }] } });
    expect(((await gaps(series.seriesId)).json() as MagazineIssueGapsResponse).issueGaps).toBeNull();
    const stranger = await createUserAndLogin(ctx);
    expect((await gaps(seriesId, stranger.accessToken)).statusCode).toBe(404);
  });
});
