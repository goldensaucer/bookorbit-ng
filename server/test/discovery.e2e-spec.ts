import { randomUUID } from 'crypto';
import { hash } from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import type { DiscoveryBookSimilar, DiscoveryOverview, DiscoveryRunStatus, DiscoveryShelves } from '@bookorbit/types';

import * as schema from '../src/db/schema';
import type { DiscoverySimilarBook } from '../src/db/schema';
import { GoodreadsSimilarClient, type GoodreadsAnswer, type WorkLookupQuery } from '../src/modules/discovery/goodreads-similar.client';
import { ProviderConfigService } from '../src/modules/metadata-preferences/provider-config.service';
import { closeE2EContext, createE2EContext, seedLibrary, type E2EContext } from './e2e/app-harness';

const TIMEOUT = 120_000;
const E2E_ROOT = `/tmp/bookorbit-discovery-${randomUUID()}`;
/** Keeps this run's folders and titles apart from an earlier run's on the same database. */
const RUN = String(Date.now()).slice(-9);
const DUNE_WORK = `${RUN}00`;

function similar(index: number, title: string, author: string): DiscoverySimilarBook {
  return {
    workId: `${RUN}${10 + index}`,
    bookId: `${RUN}${50 + index}`,
    title,
    author,
    imageUrl: null,
    pageCount: 400,
    rating: 4.2,
    ratingsCount: 90_000,
    description: `About ${title}.`,
  };
}

const HYPERION = similar(0, 'Hyperion', 'Dan Simmons');
const FALL = similar(1, 'The Fall of Hyperion', 'Dan Simmons');
const FOUNDATION = similar(2, 'Foundation', 'Isaac Asimov');
const NEUROMANCER = similar(3, 'Neuromancer', 'William Gibson');
const MESSIAH = similar(4, 'Dune Messiah', 'Frank Herbert');

/** What the stand-in Goodreads knows: a work for a title, and a reader list for a work. */
const WORKS = new Map<string, string>([['Dune', DUNE_WORK]]);
const LISTS = new Map<string, DiscoverySimilarBook[]>([[DUNE_WORK, [HYPERION, FALL, FOUNDATION, NEUROMANCER, MESSIAH]]]);

describe('Discovery (docker e2e)', { timeout: TIMEOUT }, () => {
  let ctx: E2EContext;
  let goodreads: GoodreadsSimilarClient;
  let findWorkId: ReturnType<typeof vi.spyOn>;
  let fetchSimilar: ReturnType<typeof vi.spyOn>;
  let main: { libraryId: number; libraryFolderId: number };
  let hidden: { libraryId: number; libraryFolderId: number };
  let magazines: { libraryId: number; libraryFolderId: number };
  let sequence = 0;
  let reader: { id: number; token: string };
  let wide: { id: number; token: string };
  let stranger: { id: number; token: string };
  let dune: number;
  let hyperion: number;

  async function createUser(libraryIds: number[]) {
    const username = `discovery-${randomUUID()}`;
    const password = 'DiscoveryUser123!';
    const [user] = await ctx.db
      .insert(schema.users)
      .values({ username, name: 'Discovery Reader', passwordHash: await hash(password, 4), isDefaultPassword: false, provisioningMethod: 'local' })
      .returning({ id: schema.users.id });
    for (const libraryId of libraryIds) await ctx.db.insert(schema.userLibraryAccess).values({ userId: user.id, libraryId, accessLevel: 'viewer' });
    const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password } });
    return { id: user.id, token: (login.json() as { accessToken: string }).accessToken };
  }

  async function createBook(
    library: { libraryId: number; libraryFolderId: number },
    title: string,
    authorName: string,
    isbn13: string | null = null,
  ) {
    sequence++;
    const [book] = await ctx.db
      .insert(schema.books)
      .values({ libraryId: library.libraryId, libraryFolderId: library.libraryFolderId, folderPath: `discovery-${RUN}-${sequence}` })
      .returning({ id: schema.books.id });
    await ctx.db.insert(schema.bookMetadata).values({ bookId: book.id, title, isbn13 });
    const [existing] = await ctx.db.select({ id: schema.authors.id }).from(schema.authors).where(eq(schema.authors.name, authorName)).limit(1);
    const authorId = existing?.id ?? (await ctx.db.insert(schema.authors).values({ name: authorName }).returning({ id: schema.authors.id }))[0].id;
    await ctx.db.insert(schema.bookAuthors).values({ bookId: book.id, authorId, displayOrder: 0 });
    return book.id;
  }

  async function addRead(userId: number, bookId: number, endedOn: string, rating: number | null = null) {
    await ctx.db.insert(schema.readingAttempts).values({ userId, bookId, endedOn, outcome: 'completed', origin: 'manual', rating });
  }

  function call(method: 'GET' | 'POST' | 'DELETE', url: string, token?: string, payload?: object) {
    return ctx.app.inject({ method, url: `/api/v1/discovery${url}`, headers: token ? { authorization: `Bearer ${token}` } : {}, payload });
  }

  async function overview(token: string): Promise<DiscoveryOverview> {
    const response = await call('GET', '', token);
    expect(response.statusCode).toBe(200);
    return response.json();
  }

  async function refreshAndWait(token: string): Promise<void> {
    const started = await call('POST', '/refresh', token);
    expect(started.statusCode).toBe(202);
    expect((started.json() as DiscoveryRunStatus).running).toBe(true);
    for (let attempt = 0; attempt < 200; attempt++) {
      const status = (await call('GET', '/status', token)).json() as DiscoveryRunStatus;
      if (!status.running) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('refresh did not finish');
  }

  function titles(body: DiscoveryOverview): string[] {
    return body.suggestions.map((suggestion) => suggestion.title);
  }

  beforeAll(async () => {
    ctx = await createE2EContext({ isolateAppData: true });
    // Lookups and lists are shared by every reader, so an earlier run's would answer for this one.
    await ctx.db.delete(schema.discoveryWorkLookups);
    await ctx.db.delete(schema.discoverySimilarLists);
    main = await seedLibrary(ctx.db, { rootPath: `${E2E_ROOT}/main`, mode: 'book_per_file', watch: false });
    hidden = await seedLibrary(ctx.db, { rootPath: `${E2E_ROOT}/hidden`, mode: 'book_per_file', watch: false });
    magazines = await seedLibrary(ctx.db, { rootPath: `${E2E_ROOT}/magazines`, mode: 'book_per_file', watch: false });
    await ctx.db.update(schema.libraries).set({ contentType: 'magazines' }).where(eq(schema.libraries.id, magazines.libraryId));

    reader = await createUser([main.libraryId, magazines.libraryId]);
    wide = await createUser([main.libraryId, hidden.libraryId]);
    stranger = await createUser([main.libraryId]);

    dune = await createBook(main, 'Dune', 'Frank Herbert', '9780441013593');
    hyperion = await createBook(main, 'Hyperion', 'Dan Simmons');
    const fall = await createBook(main, 'The Fall of Hyperion', 'Dan Simmons');
    await createBook(hidden, 'Foundation', 'Isaac Asimov');
    const issue = await createBook(magazines, 'Wired 2026-01', 'Wired');

    await addRead(reader.id, dune, '2026-10-01', 5);
    await addRead(reader.id, issue, '2026-11-01');
    await addRead(wide.id, dune, '2026-09-01');
    // Marked as read without a recorded read: not a reason for suggestions, but not one to suggest either.
    await ctx.db.insert(schema.userBookStatus).values({ userId: reader.id, bookId: fall, status: 'read', source: 'manual' });
    await ctx.db.insert(schema.readingAttempts).values({
      userId: reader.id,
      bookId: null,
      endedOn: '2025-02-02',
      outcome: 'completed',
      origin: 'manual',
      bookTitleSnapshot: `Deleted Classic ${RUN}`,
      bookAuthorsSnapshot: JSON.stringify(['Gone Author']),
      bookLibraryIdSnapshot: main.libraryId,
    });

    goodreads = ctx.app.get(GoodreadsSimilarClient);
    findWorkId = vi.spyOn(goodreads, 'findWorkId').mockImplementation((query: WorkLookupQuery): Promise<GoodreadsAnswer<string | null>> => {
      if (query.title.startsWith('Blocked')) return Promise.resolve({ outcome: 'blocked' });
      return Promise.resolve({ outcome: 'ok', value: WORKS.get(query.title) ?? null });
    });
    fetchSimilar = vi.spyOn(goodreads, 'fetchSimilar').mockImplementation((workId: string): Promise<GoodreadsAnswer<DiscoverySimilarBook[]>> => {
      const list = LISTS.get(workId);
      return Promise.resolve(list ? { outcome: 'ok', value: list } : { outcome: 'unavailable' });
    });
  });

  afterAll(async () => {
    await closeE2EContext(ctx);
  });

  it('needs a signed-in reader on every route', async () => {
    const responses = await Promise.all([
      call('GET', ''),
      call('GET', '/status'),
      call('POST', '/refresh'),
      call('POST', '/dismissals', undefined, { workId: '1', title: 'x' }),
      call('DELETE', '/dismissals'),
      call('DELETE', '/dismissals/1'),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual([401, 401, 401, 401, 401, 401]);
  });

  it('counts finished books before anything has been looked up, magazines left out', async () => {
    const body = await overview(reader.token);

    expect(body.suggestions).toEqual([]);
    expect(body.seeds).toEqual({ total: 2, used: 0, pending: 2, unmatched: 0 });
    expect(body).toMatchObject({
      lastRefreshedAt: null,
      lastOutcome: null,
      run: { running: false },
      goodreadsEnabled: true,
      hardcover: 'not_connected',
      dismissedCount: 0,
    });
  });

  it('builds suggestions from a refresh, flags the library copy and leaves out what was read', async () => {
    await refreshAndWait(reader.token);
    const body = await overview(reader.token);

    expect(findWorkId).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Dune', author: 'Frank Herbert', isbn: '9780441013593' }),
      expect.anything(),
    );
    expect(titles(body)).toEqual(['Hyperion', 'Foundation', 'Neuromancer', 'Dune Messiah']);
    expect(body.suggestions[0]).toMatchObject({
      workId: HYPERION.workId,
      goodreadsBookId: HYPERION.bookId,
      author: 'Dan Simmons',
      rating: 4.2,
      ratingsCount: 90_000,
      pageCount: 400,
      description: 'About Hyperion.',
      becauseOf: [{ title: 'Dune', bookId: dune }],
      becauseOfCount: 1,
      libraryBook: { id: hyperion, readStatus: null },
      onHardcoverWantToRead: false,
    });
    // Foundation sits in a library this reader cannot open.
    expect(body.suggestions[1]?.libraryBook).toBeNull();
    expect(body.seeds).toEqual({ total: 2, used: 1, pending: 0, unmatched: 1 });
    expect(body.lastOutcome).toBe('ok');
    expect(body.lastRefreshedAt).not.toBeNull();
  });

  it('asks Goodreads for nothing it already has', async () => {
    findWorkId.mockClear();
    fetchSimilar.mockClear();

    await refreshAndWait(reader.token);

    expect(findWorkId).not.toHaveBeenCalled();
    expect(fetchSimilar).not.toHaveBeenCalled();
  });

  it('gives each reader their own suggestions from the shared lists', async () => {
    const forWide = await overview(wide.token);
    expect(titles(forWide)).toEqual(['Hyperion', 'The Fall of Hyperion', 'Foundation', 'Neuromancer', 'Dune Messiah']);
    expect(forWide.suggestions[2]?.libraryBook).toMatchObject({ readStatus: null });
    expect(forWide.lastRefreshedAt).toBeNull();

    const forStranger = await overview(stranger.token);
    expect(forStranger.suggestions).toEqual([]);
    expect(forStranger.seeds.total).toBe(0);
  });

  it('dismisses a suggestion for that reader only, and brings it back', async () => {
    const dismissed = await call('POST', '/dismissals', reader.token, { workId: NEUROMANCER.workId, title: 'Neuromancer' });
    expect(dismissed.statusCode).toBe(204);
    await call('POST', '/dismissals', reader.token, { workId: NEUROMANCER.workId, title: 'Neuromancer' });

    const after = await overview(reader.token);
    expect(titles(after)).toEqual(['Hyperion', 'Foundation', 'Dune Messiah']);
    expect(after.dismissedCount).toBe(1);
    expect(titles(await overview(wide.token))).toContain('Neuromancer');

    expect((await call('DELETE', `/dismissals/${NEUROMANCER.workId}`, wide.token)).statusCode).toBe(204);
    expect((await overview(reader.token)).dismissedCount).toBe(1);

    expect((await call('DELETE', `/dismissals/${NEUROMANCER.workId}`, reader.token)).statusCode).toBe(204);
    const restored = await overview(reader.token);
    expect(titles(restored)).toContain('Neuromancer');
    expect(restored.dismissedCount).toBe(0);
  });

  it('brings every dismissed suggestion back at once', async () => {
    await call('POST', '/dismissals', reader.token, { workId: NEUROMANCER.workId, title: 'Neuromancer' });
    await call('POST', '/dismissals', reader.token, { workId: MESSIAH.workId, title: 'Dune Messiah' });
    expect((await overview(reader.token)).dismissedCount).toBe(2);

    expect((await call('DELETE', '/dismissals', reader.token)).statusCode).toBe(204);

    expect((await overview(reader.token)).dismissedCount).toBe(0);
  });

  it('rejects a dismissal that is not a work id and a title, and nothing else', async () => {
    const bad = [
      { workId: 'abc', title: 'x' },
      { workId: '12', title: '' },
      { workId: '12' },
      { workId: 12, title: 'x' },
      { workId: '12', title: 'x', userId: wide.id },
    ];
    for (const payload of bad) {
      expect((await call('POST', '/dismissals', reader.token, payload)).statusCode).toBe(400);
    }
    expect((await call('DELETE', '/dismissals/not-a-number', reader.token)).statusCode).toBe(400);
    expect((await overview(reader.token)).dismissedCount).toBe(0);
  });

  it('stops counting reads of books in a library the reader can no longer open', async () => {
    const access = and(eq(schema.userLibraryAccess.userId, reader.id), eq(schema.userLibraryAccess.libraryId, main.libraryId));
    await ctx.db.delete(schema.userLibraryAccess).where(access);
    try {
      const body = await overview(reader.token);
      expect(body.seeds.total).toBe(0);
      expect(body.suggestions).toEqual([]);
    } finally {
      await ctx.db.insert(schema.userLibraryAccess).values({ userId: reader.id, libraryId: main.libraryId, accessLevel: 'viewer' });
    }
    expect((await overview(reader.token)).seeds.total).toBe(2);
  });

  it('refuses to refresh while the Goodreads provider is turned off, and says so', async () => {
    const providerConfig = ctx.app.get(ProviderConfigService);
    const real = await providerConfig.getConfig();
    const off = vi.spyOn(providerConfig, 'getConfig').mockResolvedValue({ ...real, goodreads: { ...real.goodreads, enabled: false } });
    try {
      expect((await call('POST', '/refresh', reader.token)).statusCode).toBe(409);
      const body = await overview(reader.token);
      expect(body.goodreadsEnabled).toBe(false);
      expect(titles(body)).toContain('Hyperion');
    } finally {
      off.mockRestore();
    }
  });

  it('records a refresh that Goodreads cut short and keeps what it had', async () => {
    const blockedBook = await createBook(main, `Blocked Book ${RUN}`, 'Someone New');
    await addRead(reader.id, blockedBook, '2026-12-01');

    await refreshAndWait(reader.token);
    const body = await overview(reader.token);

    expect(body.lastOutcome).toBe('blocked');
    expect(body.seeds).toEqual({ total: 3, used: 1, pending: 1, unmatched: 1 });
    expect(titles(body)).toContain('Hyperion');
  });

  describe('for one book', () => {
    function bookSimilar(method: 'GET' | 'POST', bookId: number | string, token?: string) {
      return call(method, `/books/${bookId}/similar`, token);
    }

    async function stored(bookId: number, token: string): Promise<DiscoveryBookSimilar> {
      const response = await bookSimilar('GET', bookId, token);
      expect(response.statusCode).toBe(200);
      return response.json();
    }

    it('needs a signed-in reader and a numeric book id', async () => {
      expect((await bookSimilar('GET', dune)).statusCode).toBe(401);
      expect((await bookSimilar('POST', dune)).statusCode).toBe(401);
      expect((await bookSimilar('GET', 'abc', reader.token)).statusCode).toBe(400);
      expect((await bookSimilar('POST', 'abc', reader.token)).statusCode).toBe(400);
    });

    it('answers from what a refresh stored, leaving out what each reader already has', async () => {
      findWorkId.mockClear();
      fetchSimilar.mockClear();

      const forReader = await stored(dune, reader.token);
      const forWide = await stored(dune, wide.token);

      expect(forReader).toMatchObject({ state: 'ready', canFetch: true });
      // Hyperion and its sequel are in the reader's library; Foundation is in one only `wide` can open.
      expect(forReader.books.map((entry) => entry.title)).toEqual(['Foundation', 'Neuromancer', 'Dune Messiah']);
      expect(forReader.books[0]).toEqual({
        workId: FOUNDATION.workId,
        goodreadsBookId: FOUNDATION.bookId,
        title: 'Foundation',
        author: 'Isaac Asimov',
        coverUrl: FOUNDATION.imageUrl,
        rating: 4.2,
        ratingsCount: 90_000,
        pageCount: 400,
        description: 'About Foundation.',
      });
      expect(forWide.books.map((entry) => entry.title)).toEqual(['Neuromancer', 'Dune Messiah']);
      expect(findWorkId).not.toHaveBeenCalled();
      expect(fetchSimilar).not.toHaveBeenCalled();
    });

    it('leaves out a book the reader dismissed from Discover', async () => {
      await call('POST', '/dismissals', reader.token, { workId: NEUROMANCER.workId, title: 'Neuromancer' });
      try {
        expect((await stored(dune, reader.token)).books.map((entry) => entry.title)).toEqual(['Foundation', 'Dune Messiah']);
        expect((await stored(dune, wide.token)).books.map((entry) => entry.title)).toContain('Neuromancer');
      } finally {
        await call('DELETE', '/dismissals', reader.token);
      }
    });

    it('asks Goodreads only on request, and remembers a book it does not have', async () => {
      findWorkId.mockClear();

      expect(await stored(hyperion, reader.token)).toEqual({ state: 'not_fetched', canFetch: true, books: [] });
      expect(findWorkId).not.toHaveBeenCalled();

      const asked = await bookSimilar('POST', hyperion, reader.token);

      expect(asked.statusCode).toBe(200);
      expect(asked.json()).toEqual({ state: 'unmatched', canFetch: true, books: [] });
      expect(findWorkId).toHaveBeenCalledTimes(1);
      expect(findWorkId).toHaveBeenCalledWith({ title: 'Hyperion', author: 'Dan Simmons', isbn: null });
      expect((await stored(hyperion, stranger.token)).state).toBe('unmatched');
      expect((await bookSimilar('POST', hyperion, stranger.token)).statusCode).toBe(200);
      expect(findWorkId).toHaveBeenCalledTimes(1);
    });

    it('is not found for a magazine issue or a book in a library the reader cannot open', async () => {
      const hiddenBook = await createBook(hidden, `Hidden Book ${RUN}`, 'Hidden Author');
      const issue = await createBook(magazines, `Wired ${RUN}`, 'Wired');

      expect((await bookSimilar('GET', hiddenBook, reader.token)).statusCode).toBe(404);
      expect((await bookSimilar('POST', hiddenBook, reader.token)).statusCode).toBe(404);
      expect((await bookSimilar('GET', issue, reader.token)).statusCode).toBe(404);
      expect((await bookSimilar('GET', 2_000_000_000, reader.token)).statusCode).toBe(404);
      expect((await stored(hiddenBook, wide.token)).state).toBe('not_fetched');
    });

    it('answers 503 and stores nothing when Goodreads does not answer', async () => {
      const blockedBook = await createBook(main, `Blocked Solo ${RUN}`, 'Someone Else');

      expect((await bookSimilar('POST', blockedBook, reader.token)).statusCode).toBe(503);
      expect((await stored(blockedBook, reader.token)).state).toBe('not_fetched');
    });

    it('refuses to ask while the Goodreads provider is turned off, and still shows what is stored', async () => {
      const providerConfig = ctx.app.get(ProviderConfigService);
      const real = await providerConfig.getConfig();
      const off = vi.spyOn(providerConfig, 'getConfig').mockResolvedValue({ ...real, goodreads: { ...real.goodreads, enabled: false } });
      try {
        expect((await bookSimilar('POST', hyperion, reader.token)).statusCode).toBe(409);
        const body = await stored(dune, reader.token);
        expect(body).toMatchObject({ state: 'ready', canFetch: false });
        expect(body.books).toHaveLength(3);
      } finally {
        off.mockRestore();
      }
    });
  });

  describe('grouped for shelves', () => {
    const CRIME = `Crime ${RUN}`;
    const FIRST = `Shelf Seed One ${RUN}`;
    const SECOND = `Shelf Seed Two ${RUN}`;
    const firstList = Array.from({ length: 5 }, (_, index) => similar(20 + index, `After One ${index} ${RUN}`, `Shelf Author A${index}`));
    const secondList = Array.from({ length: 5 }, (_, index) => similar(30 + index, `After Two ${index} ${RUN}`, `Shelf Author B${index}`));
    let shelver: { id: number; token: string };
    let first: number;

    async function shelves(token: string): Promise<DiscoveryShelves> {
      const response = await call('GET', '/shelves', token);
      expect(response.statusCode).toBe(200);
      return response.json();
    }

    beforeAll(async () => {
      shelver = await createUser([main.libraryId]);
      first = await createBook(main, FIRST, 'Shelf Seed Author');
      const second = await createBook(main, SECOND, 'Another Seed Author');
      const untagged = await createBook(main, `Shelf Seed Three ${RUN}`, 'Third Seed Author');
      // In the reader's library already, so no shelf offers it.
      await createBook(main, firstList[1].title, 'Shelf Author A1');

      const [genre] = await ctx.db.insert(schema.genres).values({ name: CRIME }).returning({ id: schema.genres.id });
      await ctx.db.insert(schema.bookGenres).values([
        { bookId: first, genreId: genre.id },
        { bookId: second, genreId: genre.id },
      ]);
      await addRead(shelver.id, first, '2026-11-20', 5);
      await addRead(shelver.id, second, '2026-06-01');
      await addRead(shelver.id, untagged, '2026-01-05');

      WORKS.set(FIRST, `${RUN}91`).set(SECOND, `${RUN}92`);
      LISTS.set(`${RUN}91`, firstList).set(`${RUN}92`, secondList);
    });

    it('needs a signed-in reader', async () => {
      expect((await call('GET', '/shelves')).statusCode).toBe(401);
    });

    it('counts finished books and has no shelves before anything has been looked up', async () => {
      expect(await shelves(shelver.token)).toEqual({ becauseYouRead: [], suggestedGenres: [], finishedCount: 3, lastRefreshedAt: null });
    });

    it('makes a shelf for each finished book and each genre, of books the reader does not have', async () => {
      await refreshAndWait(shelver.token);
      findWorkId.mockClear();
      fetchSimilar.mockClear();

      const body = await shelves(shelver.token);

      expect(body.finishedCount).toBe(3);
      expect(body.lastRefreshedAt).not.toBeNull();
      expect(body.becauseYouRead.map((shelf) => shelf.seed.title)).toEqual([FIRST, SECOND]);
      expect(body.becauseYouRead[0]?.seed.bookId).toBe(first);
      expect(body.becauseYouRead[0]?.books.map((book) => book.title)).toEqual([0, 2, 3, 4].map((index) => firstList[index].title));
      expect(body.becauseYouRead[1]?.books.map((book) => book.title)).toEqual(secondList.map((book) => book.title));
      expect(body.becauseYouRead[1]?.books[0]).toEqual({
        workId: secondList[0].workId,
        goodreadsBookId: secondList[0].bookId,
        title: secondList[0].title,
        author: 'Shelf Author B0',
        coverUrl: null,
        rating: 4.2,
        ratingsCount: 90_000,
        pageCount: 400,
        description: `About ${secondList[0].title}.`,
      });

      // The genre comes from the library's own tags; the finished book without one counts for none.
      expect(body.suggestedGenres.map((shelf) => shelf.genre)).toEqual([CRIME]);
      const genreTitles = body.suggestedGenres[0]?.books.map((book) => book.title) ?? [];
      expect([...genreTitles].sort()).toEqual([...firstList.filter((_, index) => index !== 1), ...secondList].map((book) => book.title).sort());
      // The better rated, later read leads its genre's shelf.
      expect(genreTitles[0]).toBe(firstList[0].title);

      expect(findWorkId).not.toHaveBeenCalled();
      expect(fetchSimilar).not.toHaveBeenCalled();
    });

    it('leaves out a book the reader dismissed, for that reader only', async () => {
      await call('POST', '/dismissals', shelver.token, { workId: secondList[2].workId, title: secondList[2].title });
      try {
        const body = await shelves(shelver.token);
        expect(body.becauseYouRead[1]?.books.map((book) => book.title)).not.toContain(secondList[2].title);
        expect(body.suggestedGenres[0]?.books.map((book) => book.title)).not.toContain(secondList[2].title);
      } finally {
        await call('DELETE', '/dismissals', shelver.token);
      }
    });

    it('has none of them for a reader who has finished nothing', async () => {
      expect(await shelves(stranger.token)).toEqual({ becauseYouRead: [], suggestedGenres: [], finishedCount: 0, lastRefreshedAt: null });
    });
  });
});
