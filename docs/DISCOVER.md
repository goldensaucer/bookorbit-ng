# Discover

Discover suggests books to read next, worked out from the books a reader has finished. Open it from **Discover** in the Reading section of the sidebar, or at `/discover`.

It is a fork feature (branch `magazines`); upstream BookOrbit does not have it.

## What it shows

Each suggestion is a card with the cover, title, author, the Goodreads rating and number of ratings, the page count, a short description, and the reason it is there: "Because you read ...", naming up to three finished books. A finished book that is still in the library is a link to it.

From a card a reader can:

- **Open book**, when the library already has a copy. The card is marked "In your library".
- **Request** it, when they may request books and have not hidden requests. This opens the request search already looking for that title and author.
- Open it on **Goodreads**, or search for it on **Hardcover**.
- Dismiss it with the cross. A dismissed book is not suggested again; the toast has an Undo, and "Bring them back" above the list restores every dismissed book.

Above the list, a filter narrows the page to books the library does not have or to ones it does. A suggestion that is on the reader's Hardcover want-to-read shelf is marked as such.

Nothing is suggested that the reader has already finished, in the library or on Hardcover, and a library copy they have marked as read is left out as well.

## On the dashboard

The **Suggested for You** shelf shows the same suggestions as covers, leaving out the ones the library already has, so everything on it is a book to go and find. It is on by default for a dashboard that has never been customized; on one that has, choose Customize and add it from the tray under the page. Like any shelf it can be moved, given two or three rows, or taken off.

A cover opens the book on Goodreads in a new tab, **Request** under it opens the request search for readers who may request books, and **See all** opens Discover, where suggestions can be dismissed. The shelf only shows what Discover has stored and never asks Goodreads for anything, so it is empty until Discover has been opened once; it says so and links there.

Two more shelves split the same suggestions up. Neither is on by default: add them from the same tray, as many of each as the dashboard has room for. The tray keeps offering these two while one is on the page; every other shelf it offers once.

- **Because You Read** is about one finished book: "Because You Read Orphan X" shows what readers of that book also enjoyed. The first such shelf takes the finished book that counts most (rated well, read lately), a second one takes the next, and so on.
- **Suggested by Genre** is about one genre: "Suggested Crime for You" shows what readers of the finished books in that genre also enjoyed. Genres are the ones the library gives the finished books, so a finished book that is not in the library, or has no genre, counts for none. A genre needs two finished books behind it, and one that nearly every finished book carries, such as "Fiction" for a reader of novels, comes after the ones that tell tastes apart.

Both show only books to go and find: nothing the library already has (read or not), nothing finished and nothing dismissed. A shelf needs four such books, and a book or genre whose shelf would mostly repeat an earlier one is skipped, so two books of one series, or "Thriller" and "Thrillers", do not make two shelves of the same covers. A shelf with no book or genre left for its place says so. Like the first shelf they only show what Discover has stored.

"Discover Something New", the older shelf with the similar name, is a different thing: a random pick of books the library already has.

## On a book's page

The row of related books under a book's details has a fourth tab, **Readers Also Enjoyed**, after More in Series, By Author and Similar Books. Those three list books in the library; this one lists what Goodreads readers of the open book also enjoyed that the reader does not have, has not finished and has not dismissed in Discover. Each is a cover that opens on Goodreads, with **Request** under it where requests are allowed.

For a finished book that Discover has already looked up, the tab answers at once. For any other book, opening the tab has the server look the book up, which takes a few seconds; the tab says so while it waits. A book page that is opened without the tab being opened sends nothing to Goodreads. The exception is a book with no other shelf to show (nothing else in its series, by its author or similar to it in the library): there this tab is the one that is open, so the lookup starts with the page.

If Goodreads does not answer, the tab says so and offers **Try again**; it does not ask again by itself. The answer is stored for everyone, so the next reader to open that book sees it straight away, each with their own library taken out. Magazine issues have no such tab, and neither does a book Goodreads has no match for.

## Where suggestions come from

1. **Finished books.** Every completed read in Reading History counts, except issues in magazine libraries. A read whose book has since been deleted still counts, under the title and author it had. If the reader has connected Hardcover (Settings, Accounts, Hardcover), the books on their Hardcover "Read" shelf count too, which usually reaches further back than the library does.
2. **The strongest fifty.** Finished books are weighted by the reader's rating (five stars counts most, an unrated book counts as neutral, and anything rated under three stars is left out) and by how recently they were finished. The fifty that weigh most are used.
3. **Readers also enjoyed.** For each of those, the server finds the book on Goodreads and reads its public "Readers also enjoyed" list, about twenty to thirty books.
4. **Ranking.** A book gains from every finished book whose list names it: more from one the reader rated well or finished lately, and more the higher it stands on that list. Well-rated books rise a little, the very best-known ones (over 500,000 ratings) are eased down so they do not crowd out everything else, and no author gets more than three places. The best sixty are shown.

Hardcover has no recommendations or similar-books API (it is on their roadmap), so it supplies the reader's shelves and Goodreads supplies the lists.

## Refreshing

Opening the page reads only what the server has already stored, so it is quick. The **Refresh** button starts a background run for the reader, and the first visit starts one on its own. A run:

1. copies the reader's Hardcover read and want-to-read shelves, if Hardcover is connected;
2. finds the Goodreads work for each finished book that has not been looked up;
3. reads the list for each work that has none stored, or whose stored list is over 90 days old.

Requests to Goodreads go out one at a time, at least 1.5 seconds apart, and that pace is shared by every reader on the server. A first run over fifty finished books takes about three to five minutes (nine books took 27 seconds in a trial); later runs only fetch what is new. The page shows the step and a count, fills in as lists arrive, and the run carries on if the page is closed. Leaving it running does not hold anything else up.

Everything read is stored as it arrives, so a run that is cut short loses nothing and the next one continues from there. A book Goodreads has no match for is asked about again after 30 days.

If Goodreads answers with a bot check or a rate limit, the run stops at once rather than pressing on, and the page says that the last refresh was cut short. What was read before that is kept. Try again later.

## What leaves the server

- **To Goodreads:** the title, author and ISBN of finished books, and of a book whose Readers Also Enjoyed tab a reader opens, as searches, and the id of the matching work. These are plain page requests from the server with no account, cookie or reader identifier, the same way the Goodreads metadata provider works. Goodreads sees the server's address, not who the reader is.
- **To Hardcover:** a request for the reader's own shelves, made with the token they saved for Hardcover sync. Nothing is written to Hardcover.
- **Covers** on the page load in the reader's browser from Goodreads' image host, without a referrer.

Work lookups and lists are stored once for the whole server, since they are the same for everyone. Which books a reader finished, dismissed or shelved is stored per reader and never shown to anyone else. Suggestions respect library access and content filters: a book in a library the reader cannot see is never the reason for a suggestion and is never shown as "In your library".

## For administrators

Discover follows the Goodreads switch in the metadata provider settings (Settings, Metadata, Providers). With Goodreads turned off, the page still shows what is stored but says refreshes are off, and `POST /discovery/refresh` answers 409. No other setting or permission is involved: every signed-in reader has their own Discover page.

Runs are held in memory. A server restart ends a run in progress; the reader presses Refresh to carry on.

With Goodreads turned off, a book's Readers Also Enjoyed tab still shows a list that is already stored, a book with no stored list has no such tab, and `POST /discovery/books/:bookId/similar` answers 409.

Logs use four events:

- `[discovery.refresh]` with `[start]`, `[end]` (outcome, seeds, lookups, lists) and `[fail]` per run.
- `[discovery.book_similar]` with `[start]`, `[end]` (matched, lookedUp, listed) and `[fail]` each time Goodreads is asked about one book for its page.
- `[discovery.goodreads]` per request, at debug level, and at warn level when a request fails or is blocked.
- `[discovery.hardcover_shelves]` when shelves are copied.

## API

All routes are under `/api/v1/discovery`, need a signed-in user, and only ever act on that user's own data.

| Route                         | What it does                                                                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /`                       | Suggestions, counts of finished books used, pending and unmatched, last refresh, current run.                                                                                         |
| `GET /shelves`                | The same suggestions grouped for shelves: `becauseYouRead` (one finished book each) and `suggestedGenres` (one genre each), books the reader does not have only.                      |
| `GET /status`                 | The current run: running, phase (`shelves`, `lookups`, `lists`), done, total.                                                                                                         |
| `POST /refresh`               | Starts a run, or returns the one already running. 202; 409 when Goodreads is turned off.                                                                                              |
| `POST /dismissals`            | Body `{ workId, title }`. Stops a book being suggested. 204.                                                                                                                          |
| `DELETE /dismissals/:workId`  | Brings one dismissed book back. 204.                                                                                                                                                  |
| `DELETE /dismissals`          | Brings every dismissed book back. 204.                                                                                                                                                |
| `GET /books/:bookId/similar`  | What is stored about one library book's readers: `state` (`ready`, `not_fetched`, `unmatched`), `canFetch`, and the books the reader does not have. Sends nothing to Goodreads.       |
| `POST /books/:bookId/similar` | Asks Goodreads about that book, then answers as the `GET` does. 200; 409 when Goodreads is turned off, 503 when it does not answer, 429 when eight books are already being looked up. |

Both book routes answer 404 for a magazine issue and for a book outside the reader's libraries or content filters.

Shared types are in `packages/types/src/discovery.ts`. The dashboard shelves are the `suggested`, `because-you-read` and `suggested-genre` shelf types in `packages/types/src/dashboard.ts`. They hold no library books, so the dashboard scroller routes answer them with an empty list and clients fill them instead: `suggested` from `GET /discovery`, the other two from `GET /discovery/shelves`, where the first shelf of a kind shows the first entry of its list and the next shelf the next. That route returns up to eight shelves of each kind with up to 40 books each, and `finishedCount` and `lastRefreshedAt` so an empty shelf can say why.

## Development notes

- Server module: `server/src/modules/discovery/`. The pure parts (keys for matching titles and authors, seed weights, ranking, parsing the Goodreads page) are in `lib/` with their own tests.
- Client: `client/src/features/discover/`. The dashboard shelves are all `client/src/features/dashboard/components/DashboardSuggestionsShelf.vue`, which `DashboardBoard.vue` tells what to show through `lib/discover-shelves.ts`, sized like every other shelf through `lib/shelf-tiles.ts`; the grouped ones share one request per dashboard visit (`useDiscoverGroupShelf.ts`). The book page tab is in `client/src/features/book/components/detail/DiscoverRow.vue`. Shelves and tab use the cover card and composables from the Discover feature.
- Tests: unit tests sit beside the code on both sides. `server/test/discovery.e2e-spec.ts` runs the API against a real database with Goodreads stubbed out, so it makes no outside requests; it clears the shared lookup and list tables of the e2e database when it starts.
- Tables, added by migration `0186_add_discovery`: `discovery_work_lookups` and `discovery_similar_lists` (shared), `discovery_dismissals`, `discovery_shelf_entries` and `discovery_user_state` (per reader, removed with the user). As with the other fork migrations, it sits after upstream's; see "Upstream syncs" in [MAGAZINES.md](MAGAZINES.md) for what to do when upstream adds migrations.
- Upstream files touched: `HardcoverModule` now exports `HardcoverClientService`; `AppModule`, the schema and types indexes, the router, `useSidebarNav`, `en.json`, and `RequestSearchPanel.vue`, which now runs a search for `?title=` and `?author=` on the request search tab and then removes them from the address. For the dashboard shelf: the shelf type list in `packages/types/src/dashboard.ts`, `DashboardService` (two switch cases), `DashboardView.vue`, `DashboardSettingsSheet.vue`, `useDashboardConfig.ts` (the default shelves) and `useDashboardLabels.ts`; the two grouped shelves touch the same files. For the book page: `DiscoverRow.vue`, whose tab bar now scrolls sideways on a narrow screen instead of wrapping its labels.
- The grouped shelves are built in `discovery-shelves.service.ts` from the stored reader lists alone: Goodreads' lists carry no genres, so a genre shelf ranks the lists of the finished books the library tags with that genre (`lib/discovery-shelves.ts` picks the genres and drops shelves that repeat each other). Genre names are compared without regard to capitals and spacing and are not merged otherwise.
- Goodreads has no public API for this. The list is read from the `ReactComponents.SimilarBooksList` props on `/book/similar/<work id>` and the work id from the search box's JSON answers. If Goodreads changes either page, lists stop arriving: the server logs `errorClass=ParseError` for each one and the page keeps saying that finished books have not been looked up yet. `lib/goodreads-similar-parse.ts` and `lib/goodreads-book-summary.ts` are the places to fix.
- Matching a finished book to its Goodreads work needs the title and author to agree, so a study guide or a same-named book by someone else is not picked. A title counts as agreeing with or without its subtitle, and a doubled hyphen is read as the dash before one, so "Hellbent--An Orphan X Novel" is "Hellbent". The searches go in order: ISBN, title, title and author, then the title without its subtitle and the author, because Goodreads' search often finds nothing for the long form. A book stored under a very different title from the one Goodreads uses can still end up unmatched; the note under the suggestions counts these, and such a book simply contributes nothing.
- The Hardcover shelf query (`me.user_books` with status 1 and 3) is covered by unit tests against the documented schema but has not been run against the live Hardcover API, because the development database has no Hardcover connection.
