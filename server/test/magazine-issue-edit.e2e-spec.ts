import { randomUUID } from 'crypto';
import { join } from 'path';

import { eq } from 'drizzle-orm';

import type {
  BookDetail,
  MagazineIssueCoverReadingStatus,
  MagazineIssueInput,
  MagazineIssueSuggestionsResponse,
  SeriesBooksPage,
} from '@bookorbit/types';

import * as schema from '../src/db/schema';
import { createPdfFixture } from './e2e/metadata-write/metadata-write-fixture-builder';
import {
  authHeader,
  closeMetadataWriteE2EContext,
  createLibraryWithFolder,
  createMetadataWriteE2EContext,
  createUserAndLogin,
  grantLibraryAccess,
  locateBookFileByRelPath,
  triggerAndWaitForLibraryScan,
  type MetadataWriteE2EContext,
} from './e2e/metadata-write/metadata-write-harness';

const SCENARIO_TIMEOUT_MS = 90_000;

/** An issue corrected by hand on its book page, with real scans of real files around the edit. */
describe('Magazine issue edits (e2e)', { timeout: SCENARIO_TIMEOUT_MS }, () => {
  let ctx!: MetadataWriteE2EContext;

  beforeAll(async () => {
    ctx = await createMetadataWriteE2EContext();
  });

  afterAll(async () => {
    await closeMetadataWriteE2EContext(ctx);
  });

  async function detail(bookId: number): Promise<BookDetail> {
    const response = await ctx.app.inject({ method: 'GET', url: `/api/v1/books/${bookId}`, headers: authHeader(ctx.adminToken) });
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as BookDetail;
  }

  async function issueOrder(seriesId: number): Promise<Array<string | null | undefined>> {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/series/${seriesId}/books?page=0&size=50&sort=seriesIndex&order=asc`,
      headers: authHeader(ctx.adminToken),
    });
    expect(response.statusCode, response.body).toBe(200);
    return (response.json() as SeriesBooksPage).items.map((item) => item.magazineIssue?.label);
  }

  it('keeps an issue edited by hand through a rescan of its changed file, in its new place, until it is reset to its file', async () => {
    const library = await createLibraryWithFolder(ctx, { name: `magazines-edit-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, library.libraryId));
    const magazine = `Edit Weekly ${randomUUID().slice(0, 8)}`;
    const marchPath = join(magazine, `${magazine} - 2024-03.pdf`);
    await createPdfFixture(library.folderPath, marchPath, 'Layout 1');
    await createPdfFixture(library.folderPath, join(magazine, `${magazine} - 2024-05.pdf`), 'Layout 1');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    const { bookId } = await locateBookFileByRelPath(ctx, library.libraryId, marchPath);
    expect(await detail(bookId)).toMatchObject({ title: `${magazine} - March 2024`, seriesIndex: '2024.0300' });
    const june: MagazineIssueInput = {
      issueDate: '2024-06-01',
      precision: 'month',
      issueNumber: null,
      issueVolume: null,
      kind: 'special',
      label: null,
    };

    const edited = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/books/${bookId}/magazine-issue`,
      headers: authHeader(ctx.adminToken),
      payload: june,
    });

    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json()).toMatchObject({
      title: `${magazine} - June 2024`,
      seriesIndex: '2024.0600',
      publishedDate: '2024-06-01',
      magazineIssue: { label: 'June 2024', kind: 'special', source: 'manual' },
    });
    const seriesId = (edited.json() as BookDetail).seriesId!;
    expect(await issueOrder(seriesId)).toEqual(['May 2024', 'June 2024']);

    await createPdfFixture(library.folderPath, marchPath, 'Layout 2, a changed file');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    expect(await detail(bookId)).toMatchObject({
      title: `${magazine} - June 2024`,
      seriesIndex: '2024.0600',
      magazineIssue: { label: 'June 2024', source: 'manual' },
    });

    const reset = await ctx.app.inject({ method: 'DELETE', url: `/api/v1/books/${bookId}/magazine-issue`, headers: authHeader(ctx.adminToken) });

    expect(reset.statusCode, reset.body).toBe(200);
    expect(reset.json()).toMatchObject({
      title: `${magazine} - March 2024`,
      seriesIndex: '2024.0300',
      publishedDate: '2024-03-01',
      magazineIssue: { label: 'March 2024', kind: 'regular', source: 'path' },
    });
    expect(await issueOrder(seriesId)).toEqual(['March 2024', 'May 2024']);
  });

  it('reads an issue cover only for people who may edit it, and only once the server has it on', async () => {
    const status = await ctx.app.inject({ method: 'GET', url: '/api/v1/magazine-issues/cover-reading', headers: authHeader(ctx.adminToken) });
    expect(status.statusCode, status.body).toBe(200);
    expect(status.json<MagazineIssueCoverReadingStatus>()).toEqual({ enabled: false });

    const library = await createLibraryWithFolder(ctx, { name: `magazines-cover-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, library.libraryId));
    const magazine = `Cover Monthly ${randomUUID().slice(0, 8)}`;
    const path = join(magazine, `${magazine} - 2024-03.pdf`);
    await createPdfFixture(library.folderPath, path, 'Layout 1');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    const { bookId } = await locateBookFileByRelPath(ctx, library.libraryId, path);
    const url = `/api/v1/books/${bookId}/magazine-issue/cover-reading`;

    const reader = await createUserAndLogin(ctx);
    await grantLibraryAccess(ctx, reader.userId, library.libraryId, 'viewer');
    const asReader = await ctx.app.inject({ method: 'POST', url, headers: authHeader(reader.accessToken) });
    expect(asReader.statusCode, asReader.body).toBe(403);
    expect(asReader.json<{ errorCode?: string }>().errorCode).not.toBe('COVER_READING_OFF');

    const whileOff = await ctx.app.inject({ method: 'POST', url, headers: authHeader(ctx.adminToken) });
    expect(whileOff.statusCode, whileOff.body).toBe(403);
    expect(whileOff.json()).toMatchObject({ errorCode: 'COVER_READING_OFF' });
  });

  it('lists cover readings waiting for undated issues, settles one when its issue is saved, and drops one when dismissed', async () => {
    const library = await createLibraryWithFolder(ctx, { name: `magazines-suggest-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, library.libraryId));
    // Letters only, so nothing in the name reads as an issue number.
    const magazine = `Undated Monthly ${randomUUID()
      .replace(/[^a-f]/g, 'x')
      .slice(0, 8)}`;
    const volThree = join(magazine, `${magazine} - Vol. 3.pdf`);
    const volFour = join(magazine, `${magazine} - Vol. 4.pdf`);
    await createPdfFixture(library.folderPath, volThree, 'Layout 1');
    await createPdfFixture(library.folderPath, volFour, 'Layout 1');
    await createPdfFixture(library.folderPath, join(magazine, `${magazine} - 2024-05.pdf`), 'Layout 1');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    const three = (await locateBookFileByRelPath(ctx, library.libraryId, volThree)).bookId;
    const four = (await locateBookFileByRelPath(ctx, library.libraryId, volFour)).bookId;
    const seriesId = (await detail(three)).seriesId!;
    const listUrl = `/api/v1/magazine-issues/suggestions?seriesId=${seriesId}`;
    const list = async () => {
      const response = await ctx.app.inject({ method: 'GET', url: listUrl, headers: authHeader(ctx.adminToken) });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<MagazineIssueSuggestionsResponse>();
    };

    const reader = await createUserAndLogin(ctx);
    await grantLibraryAccess(ctx, reader.userId, library.libraryId, 'viewer');
    const asReader = await ctx.app.inject({ method: 'GET', url: listUrl, headers: authHeader(reader.accessToken) });
    expect(asReader.statusCode, asReader.body).toBe(403);
    expect(await list()).toEqual({ suggestions: [], pending: 0, blank: 0, unread: 2, run: null });

    const whileOff = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/magazine-issues/cover-runs',
      headers: authHeader(ctx.adminToken),
      payload: { seriesId },
    });
    expect(whileOff.statusCode, whileOff.body).toBe(403);
    expect(whileOff.json()).toMatchObject({ errorCode: 'COVER_READING_OFF' });

    const november: MagazineIssueInput = {
      issueDate: '1988-11-01',
      precision: 'month',
      issueNumber: null,
      issueVolume: '3',
      kind: 'regular',
      label: null,
    };
    await ctx.db.insert(schema.magazineIssueSuggestions).values([
      {
        bookId: three,
        printed: { date: 'NOVEMBER 1988', number: null, volume: '3', kind: null },
        issue: { ...november, label: 'November 1988 Vol. 3' },
      },
      { bookId: four, printed: { date: null, number: null, volume: null, kind: null }, issue: null },
    ]);
    const waiting = await list();
    expect(waiting).toMatchObject({ pending: 2, blank: 1, unread: 0, run: null });
    expect(waiting.suggestions.map((suggestion) => suggestion.book.id)).toEqual([three, four]);
    expect(waiting.suggestions[0]).toMatchObject({
      book: { magazineIssue: { label: 'Vol. 3', issueDate: null } },
      reading: { printed: { date: 'NOVEMBER 1988' }, issue: { issueDate: '1988-11-01', label: 'November 1988 Vol. 3' } },
    });

    const accepted = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/books/${three}/magazine-issue`,
      headers: authHeader(ctx.adminToken),
      payload: november,
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(await ctx.db.select().from(schema.magazineIssueSuggestions).where(eq(schema.magazineIssueSuggestions.bookId, three))).toEqual([]);
    expect(await list()).toMatchObject({ pending: 1, blank: 1, unread: 0, suggestions: [{ book: { id: four }, reading: { issue: null } }] });

    const dismissUrl = '/api/v1/magazine-issues/suggestions/dismiss';
    const readerDismiss = await ctx.app.inject({
      method: 'POST',
      url: dismissUrl,
      headers: authHeader(reader.accessToken),
      payload: { bookIds: [four] },
    });
    expect(readerDismiss.statusCode, readerDismiss.body).toBe(403);
    const dismissed = await ctx.app.inject({ method: 'POST', url: dismissUrl, headers: authHeader(ctx.adminToken), payload: { bookIds: [four] } });
    expect(dismissed.statusCode, dismissed.body).toBe(200);
    expect(dismissed.json()).toEqual({ dismissed: 1 });
    expect(await list()).toEqual({ suggestions: [], pending: 0, blank: 0, unread: 1, run: null });
  });
});
