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

  /** A name ending in digits could itself read as a date or an issue number. */
  function lettersOnly(): string {
    return randomUUID()
      .slice(0, 8)
      .replace(/\d/g, (digit) => 'ghijklmnop'.charAt(Number(digit)));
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

  it('stores both halves of a double issue, read from its file name or set by hand', async () => {
    const library = await createLibraryWithFolder(ctx, { name: `magazines-double-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, library.libraryId));
    const magazine = `Double Monthly ${lettersOnly()}`;
    const path = join(magazine, `${magazine} - Nov-Dec 2026.pdf`);
    await createPdfFixture(library.folderPath, path, 'Layout 1');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    const { bookId } = await locateBookFileByRelPath(ctx, library.libraryId, path);
    expect(await detail(bookId)).toMatchObject({
      title: `${magazine} - November-December 2026`,
      seriesIndex: '2026.1100',
      magazineIssue: { issueDate: '2026-11-01', issueEndDate: '2026-12-01', issueNumberEnd: null, label: 'November-December 2026', source: 'path' },
    });
    const week: MagazineIssueInput = {
      issueDate: '2025-11-08',
      precision: 'day',
      issueEndDate: '2025-11-14',
      issueNumber: '7',
      issueNumberEnd: '8',
      issueVolume: null,
      kind: 'regular',
      label: null,
    };
    const save = (payload: MagazineIssueInput) =>
      ctx.app.inject({ method: 'PUT', url: `/api/v1/books/${bookId}/magazine-issue`, headers: authHeader(ctx.adminToken), payload });

    const edited = await save(week);

    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json()).toMatchObject({
      title: `${magazine} - 8-14 November 2025 #7-8`,
      magazineIssue: { issueEndDate: '2025-11-14', issueNumber: '7', issueNumberEnd: '8', label: '8-14 November 2025 #7-8', source: 'manual' },
    });
    expect((await save({ ...week, issueEndDate: '2025-11-01' })).statusCode).toBe(400);
    expect((await save({ ...week, issueNumberEnd: '7' })).statusCode).toBe(400);
    expect((await detail(bookId)).magazineIssue).toMatchObject({ issueEndDate: '2025-11-14', issueNumberEnd: '8' });
  });

  it("reads a magazine's earlier issues again once later files prove what its names mean, leaving one edited by hand", async () => {
    const library = await createLibraryWithFolder(ctx, { name: `magazines-proof-${randomUUID()}` });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, library.libraryId));
    const magazine = `Proof Weekly ${lettersOnly()}`;
    const issuePath = (name: string) => join(magazine, `${magazine} ${name}.pdf`);
    await createPdfFixture(library.folderPath, issuePath('2024-03'), 'Layout 1');
    await createPdfFixture(library.folderPath, issuePath('2024-05'), 'Layout 1');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);
    const third = await locateBookFileByRelPath(ctx, library.libraryId, issuePath('2024-03'));
    const fifth = await locateBookFileByRelPath(ctx, library.libraryId, issuePath('2024-05'));
    expect(await detail(third.bookId)).toMatchObject({ seriesIndex: '2024.0300', magazineIssue: { label: 'March 2024', issueNumber: null } });
    const june: MagazineIssueInput = {
      issueDate: '2024-06-01',
      precision: 'month',
      issueNumber: null,
      issueVolume: null,
      kind: 'regular',
      label: null,
    };
    const edited = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/books/${fifth.bookId}/magazine-issue`,
      headers: authHeader(ctx.adminToken),
      payload: june,
    });
    expect(edited.statusCode, edited.body).toBe(200);

    await createPdfFixture(library.folderPath, issuePath('2024-13'), 'Layout 1');
    await createPdfFixture(library.folderPath, issuePath('2024-14'), 'Layout 1');
    await triggerAndWaitForLibraryScan(ctx, library.libraryId);

    const thirteenth = await locateBookFileByRelPath(ctx, library.libraryId, issuePath('2024-13'));
    expect(await detail(thirteenth.bookId)).toMatchObject({ seriesIndex: '2024.0013', magazineIssue: { label: '2024 #13', issueNumber: '13' } });
    expect(await detail(third.bookId)).toMatchObject({
      title: `${magazine} - 2024 #3`,
      seriesIndex: '2024.0003',
      magazineIssue: { label: '2024 #3', issueNumber: '3', precision: 'year', source: 'path' },
    });
    expect(await detail(fifth.bookId)).toMatchObject({ seriesIndex: '2024.0600', magazineIssue: { label: 'June 2024', source: 'manual' } });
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
