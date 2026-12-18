import { randomUUID } from 'crypto';

import { eq } from 'drizzle-orm';

import type { LibraryContentType } from '@bookorbit/types';

import { normalizeMetadataTextKey } from '../src/common/utils/metadata-text-normalize.utils';
import * as schema from '../src/db/schema';
import { DashboardBookWidgetRepository, type WidgetScope } from '../src/modules/dashboard/dashboard-book-widget.repository';
import { DashboardRepository } from '../src/modules/dashboard/dashboard.repository';
import { SeriesRepository } from '../src/modules/series/series.repository';
import {
  authHeader,
  closeAuthorizationMatrixE2EContext,
  createAuthorizationMatrixE2EContext,
  createLibraryWithFolder,
  createUserAndLogin,
  grantLibraryAccess,
  type AuthorizationMatrixE2EContext,
  type CreatedLibrary,
} from './e2e/authorization-matrix/authorization-matrix-harness';

const SCENARIO_TIMEOUT_MS = 60_000;

/** The dashboard tells a magazine from a book series by the kind of library its issues are in. */
describe('Dashboard with a magazine library (e2e)', { timeout: SCENARIO_TIMEOUT_MS }, () => {
  let ctx!: AuthorizationMatrixE2EContext;
  let widgets!: DashboardBookWidgetRepository;
  let scope!: WidgetScope;
  let accessToken!: string;
  let inoSequence = 7_000_000;

  let saga!: { seriesId: number; bookIds: number[] };
  let unopened!: { seriesId: number; bookIds: number[] };
  let magazine!: { seriesId: number; name: string; bookIds: number[] };

  async function libraryOf(contentType: LibraryContentType): Promise<CreatedLibrary> {
    const library = await createLibraryWithFolder(ctx, { name: `dashboard-${contentType}-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType }).where(eq(schema.libraries.id, library.libraryId));
    return library;
  }

  /** A series as a scan leaves it, its members numbered from 1 and added oldest first. */
  async function seedSeries(target: CreatedLibrary, name: string, count: number, format: 'epub' | 'pdf') {
    const [series] = await ctx.db
      .insert(schema.bookSeries)
      .values({ name, normalizedName: normalizeMetadataTextKey(name)! })
      .returning({ id: schema.bookSeries.id });
    const seriesId = series!.id;
    const added = Date.now();
    const books = await ctx.db
      .insert(schema.books)
      .values(
        Array.from({ length: count }, (_, index) => ({
          libraryId: target.libraryId,
          libraryFolderId: target.libraryFolderId,
          folderPath: `${target.folderPath}/${randomUUID()}`,
          status: 'present' as const,
          addedAt: new Date(added - (count - index) * 1000),
        })),
      )
      .returning({ id: schema.books.id });
    const bookIds = books.map((book) => book.id);
    await ctx.db.insert(schema.bookMetadata).values(
      bookIds.map((bookId, index) => ({
        bookId,
        title: `${name} ${index + 1}`,
        seriesId,
        seriesName: name,
        seriesIndex: String(index + 1),
        coverSource: 'extracted' as const,
        lockedFields: [],
      })),
    );
    const files = await ctx.db
      .insert(schema.bookFiles)
      .values(
        bookIds.map((bookId, index) => ({
          bookId,
          libraryFolderId: target.libraryFolderId,
          absolutePath: `${target.folderPath}/${name}/${index + 1}.${format}`,
          relPath: `${name}/${index + 1}.${format}`,
          ino: BigInt((inoSequence += 1)),
          sizeBytes: 2048,
          format,
          role: 'content' as const,
        })),
      )
      .returning({ id: schema.bookFiles.id, bookId: schema.bookFiles.bookId });
    for (const file of files) await ctx.db.update(schema.books).set({ primaryFileId: file.id }).where(eq(schema.books.id, file.bookId));
    await ctx.db
      .insert(schema.bookSeriesMemberships)
      .values(bookIds.map((bookId, index) => ({ bookId, seriesId, seriesIndex: String(index + 1), displayOrder: 0 })));
    return { seriesId, name, bookIds };
  }

  beforeAll(async () => {
    ctx = await createAuthorizationMatrixE2EContext();
    widgets = ctx.app.get(DashboardBookWidgetRepository);

    const bookLibrary = await libraryOf('books');
    const magazineLibrary = await libraryOf('magazines');
    const user = await createUserAndLogin(ctx);
    accessToken = user.accessToken;
    for (const library of [bookLibrary, magazineLibrary]) await grantLibraryAccess(ctx, user.userId, library.libraryId);
    scope = { userId: user.userId, libraryIds: [bookLibrary.libraryId, magazineLibrary.libraryId] };

    saga = await seedSeries(bookLibrary, `Saga ${randomUUID()}`, 3, 'epub');
    unopened = await seedSeries(bookLibrary, `Quartet ${randomUUID()}`, 2, 'epub');
    magazine = await seedSeries(magazineLibrary, `Wallpaper ${randomUUID()}`, 4, 'pdf');
    await ctx.db.insert(schema.magazineMetadata).values(magazine.bookIds.map((bookId) => ({ bookId })));

    // The second of each is open, so the first of the magazine is an unread first member like any book's.
    await ctx.db.insert(schema.userBookStatus).values([
      { userId: user.userId, bookId: saga.bookIds[1]!, status: 'reading', source: 'manual' },
      { userId: user.userId, bookId: magazine.bookIds[1]!, status: 'reading', source: 'manual' },
    ]);
  });

  afterAll(async () => {
    await closeAuthorizationMatrixE2EContext(ctx);
  });

  it('follows the book series a reader is in, and not the magazine', async () => {
    await expect(widgets.getActiveSeriesIds(scope, 10)).resolves.toEqual([saga.seriesId]);
  });

  it('counts the largest series among books only, though the magazine has the most members', async () => {
    await expect(widgets.getLargestSeriesIds(scope, 10)).resolves.toEqual([saga.seriesId, unopened.seriesId]);
  });

  it('draws a ladder for a book series and none for a magazine', async () => {
    const rows = await ctx.app
      .get(SeriesRepository)
      .findLadderRows({ seriesIds: [magazine.seriesId, saga.seriesId], userId: scope.userId, libraryIds: scope.libraryIds });

    expect(rows.map((row) => [row.id, row.members.length])).toEqual([[saga.seriesId, 3]]);
  });

  it('suggests the first book of an unopened series and never an issue', async () => {
    const suggested = (await widgets.getUnreadSuggestions(scope, { kind: 'longest-wait' }, 50)).map((candidate) => candidate.bookId);

    expect(suggested).toContain(unopened.bookIds[0]);
    expect(suggested).not.toContain(unopened.bookIds[1]);
    expect(suggested.filter((bookId) => magazine.bookIds.includes(bookId))).toEqual([]);
  });

  it('names the magazine of each issue that arrived, and no series for a book', async () => {
    const arrivals = await ctx.app.get(DashboardRepository).findRecentArrivals(scope.libraryIds, 50);
    const seriesOf = (bookId: number) => arrivals.find((arrival) => arrival.id === bookId)?.seriesId;

    expect(magazine.bookIds.map(seriesOf)).toEqual(magazine.bookIds.map(() => magazine.seriesId));
    expect([...saga.bookIds, ...unopened.bookIds].map(seriesOf)).toEqual([...saga.bookIds, ...unopened.bookIds].map(() => null));
  });

  it('gathers the issues that arrived together behind one cover on the recently added shelf', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/dashboard/scrollers/batch',
      headers: authHeader(accessToken),
      payload: { items: [{ id: 'recent', type: 'recently-added', limit: 20, stackIssues: true }] },
    });

    expect(response.statusCode, response.body).toBe(200);
    const [shelf] = (response.json() as { items: { books: { id: number }[]; stacks?: unknown[] }[] }).items;
    const newestIssue = magazine.bookIds.at(-1)!;
    expect(shelf!.stacks).toEqual([{ bookId: newestIssue, seriesId: magazine.seriesId, name: magazine.name, count: 4 }]);
    expect(shelf!.books.map((book) => book.id).filter((bookId) => magazine.bookIds.includes(bookId))).toEqual([newestIssue]);
  });
});
