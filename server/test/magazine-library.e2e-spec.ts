import { randomUUID } from 'crypto';

import { eq } from 'drizzle-orm';

import type { BookCard } from '@bookorbit/types';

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

  async function seedSeries(target: CreatedLibrary, name: string): Promise<{ seriesId: number; bookIds: number[] }> {
    const [series] = await ctx.db
      .insert(schema.bookSeries)
      .values({ name, normalizedName: normalizeMetadataTextKey(name)! })
      .returning({ id: schema.bookSeries.id });
    const seriesId = series!.id;
    const bookIds: number[] = [];
    // Added newest first, so added order cannot stand in for issue order.
    for (const seriesIndex of [...ISSUE_KEYS].reverse()) {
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
      await ctx.db.insert(schema.bookMetadata).values({ bookId, title: fileName, seriesId, seriesName: name, seriesIndex, lockedFields: [] });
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
});
