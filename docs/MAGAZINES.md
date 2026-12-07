# Magazines

Status: draft spec for the fork's `magazines` branch. Fork-only: not proposed upstream.

## Goal

Make BookOrbit a first-class home for magazines: each magazine is one thing on the shelf, its issues are ordered by issue date, and reading, browsing and syncing feel built for magazines rather than borrowed from books.

### The star ladder

| Stars | Experience                                                                                                                                                                             | Phase |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1     | Issues show up as loose books mixed into the library (today).                                                                                                                          | -     |
| 3     | Regex rules give issues a series and a number, but date-named issues get no order and stats count them as books.                                                                       | -     |
| 5     | A magazine library: one card per magazine, issues grouped by year and newest first, readable labels ("March 2024"), magazine-shaped covers.                                            | 1     |
| 7     | Specials and annuals understood, missing issues shown by cadence, ISSN and publisher metadata read from files, issue details editable, magazines kept out of reading stats by default. | 2     |
| 9     | Reader built for magazines (spreads, fit to width, next issue at the last page); one OPDS feed, Kobo collection and KOReader shelf per magazine; new issues arrive by themselves.      | 3     |
| 10    | A newsstand you own: a cover wall per magazine, resume any issue, search inside every issue, article contents per issue.                                                               | 4     |

## Principles

1. **Book libraries do not change.** Every magazine behaviour is gated on the library's content type, so existing libraries behave exactly as upstream.
2. **Additive, in new files.** New code lives in `server/src/modules/magazine/`, `client/src/features/magazine/` and new schema files. Edits to busy upstream files (`scanner.service.ts`, `book.service.ts`, `metadata.service.ts`) are small hook calls, to keep weekly upstream syncs easy.
3. **Upstream conventions.** House rules in `CLAUDE.md` apply: Drizzle-generated migrations, DTO validation, user scoping, `[event] [phase]` logging, bounded queries for libraries of tens of thousands of items, Vue `<script setup>` with composables.

## What exists today (verified in code)

- `libraries` has no content type (`server/src/db/schema/libraries.ts`). Cover shapes are only `2/3` and `1/1` (`packages/types/src/library.ts`).
- Organisation `book_per_folder` makes each folder one book (`server/src/modules/scanner/lib/walk.ts`), so a folder of issues would merge into a single book. Magazines need `book_per_file`.
- Series are global and matched by normalised name (`book_series_normalized_name_uidx`). Membership and order live in `book_series_memberships`; `series_index` is numeric text (`^[0-9]+([.][0-9]+)?$`), sorted by `seriesIndexOrderBy` (`server/src/common/utils/series-index-sql.utils.ts`) everywhere: series pages, OPDS, next book, library sort.
- Regex metadata (`packages/types/src/regex-metadata.ts`, `server/src/modules/metadata/regex/`) can capture series and number, but `publishedDate` must already be `YYYY-MM-DD`, so "March 2024" or "2024-03" cannot be expressed. Series units (`#`, `No.`) are only applied to comic archives (`server/src/common/utils/series-unit.utils.ts`).
- PDF metadata comes from pdf-lib with an XMP reader that knows `dc:` and BookOrbit fields only, no `prism:` (`server/src/common/pdf-xmp-reader.ts`). Embedded PDF titles fall back to the file name.
- ComicInfo `Year`/`Month`/`Day` become a date only when all three are present; `Format` is not read (`server/src/modules/metadata/lib/cbz-metadata.ts`).
- Per-user library visibility already hides a library from `shelves`, `series` and `stats` (`packages/types/src/library-visibility.ts`).
- "Collapse series" already shows one card per series in a library grid (`CollapsedSeriesCard.vue`), as a per-user, per-library preference.

## Design

### D1. Library content type

Add `libraries.content_type`, `varchar(20)`, not null, default `'books'`, check `IN ('books', 'magazines')`. Shared type `LibraryContentType` in `packages/types`. Set when the library is created and locked afterwards, like `organizationMode`.

A magazine library is created with these defaults:

| Setting                       | Value                                                 | Why                                                                |
| ----------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------ |
| `organizationMode`            | `book_per_file`, locked                               | One file is one issue.                                             |
| `coverAspectRatio`            | `3/4` (new value)                                     | Magazine covers are about 0.75 wide to tall.                       |
| Metadata precedence           | Magazine path parser first, then embedded             | Embedded PDF titles in magazines are usually junk ("Layout 1").    |
| Online book metadata fetching | Off                                                   | Book providers would match "Wired" to unrelated books.             |
| File write-back               | Off, and never writes the derived sort key into files | The sort key (D3) is an internal value.                            |
| Collapse series               | On by default                                         | The library page becomes one card per magazine with no new screen. |

### D2. Issue facts: `magazine_metadata`

A 1:1 extension table, mirroring `comic_metadata`, in a new schema file `server/src/db/schema/magazine-metadata.ts`:

| Column                     | Type                    | Notes                                                                                                               |
| -------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `book_id`                  | int, unique, FK `books` | Cascade on delete.                                                                                                  |
| `issue_date`               | `date`, null            | Start of the period the issue covers.                                                                               |
| `issue_date_precision`     | `varchar(10)`, null     | `year`, `season`, `quarter`, `month`, `week`, `day`. Needed because BookOrbit cannot store a month-only date today. |
| `issue_number`             | `varchar(20)`, null     | Numeric text, same check as `series_index`.                                                                         |
| `issue_volume`             | `varchar(20)`, null     | For "Vol. 5 No. 3".                                                                                                 |
| `issue_kind`               | `varchar(20)`, not null | `regular` (default), `special`, `annual`, `compilation`, `supplement`.                                              |
| `issue_label`              | `varchar(100)`, null    | What the UI shows: "March 2024", "Spring 2024", "#142", "Jan-Feb 2024".                                             |
| `source`                   | `varchar(20)`, not null | `path`, `embedded` or `manual`. Manual wins over rescans.                                                           |
| `created_at`, `updated_at` | timestamptz             |                                                                                                                     |

Index on `issue_date`. Generated with `pnpm db:generate add_magazine_metadata` as 0179; it is now `0181_add_magazine_metadata` (see "Upstream syncs" below).

### D3. Order by issue date through the existing series index

Every existing ordering surface (series page, OPDS, next book, collapsed cards, library sort by series) already sorts by `series_index`. Rather than teach each one about dates, a magazine issue's `series_index` is set to a **sort key** derived from its date:

```text
series_index = YYYY.MMDD   e.g. March 2024 -> 2024.0300, 15 March 2024 -> 2024.0315, 2024 -> 2024.0000
```

`seriesIndexSortKey` compares the whole and fractional parts as separate numbers, so the fraction is always four digits (`0300 < 0315 < 1200`), and the value passes the `series_index` check. Month, season and quarter issues use day `00`, so they sort before day-precise issues in the same month; a week issue uses the date of its Monday.

Issues that carry only a year and a number (`c't 25-2024`, `2024 #3`, `Private Eye/2024/Private Eye 1617`) use `YYYY.NNNN` (`2024.0025`), which keeps order for numbers up to 9999, including magazines whose numbering runs across years. Issues with a number and no date use the number; volume and number with no date use `V.NNNN` (`Vol. 5 No. 3` gives `5.0003`).

Consequences, all handled in phase 1:

- Labels: anywhere the UI would print `#2024.0300` (cover badge `seriesPositionToken`, series page), it prints `issue_label` instead when the book has magazine metadata.
- Gap detection (`server/src/db/series-gaps-sql.ts`) and series totals skip magazine libraries, otherwise a monthly magazine would show thousands of "missing" books. Magazines get their own opt-in "Possible gaps" instead (phase 2).
- Write-back never writes the sort key into files (D1).

Alternative considered: a separate date ordering added to `seriesIndexOrderBy` and every caller. Rejected for phase 1 because it touches about ten upstream call sites that change often; revisit if the sort key causes trouble.

### D4. Issue parser

A pure, table-tested function in `server/src/modules/magazine/lib/magazine-issue-parser.ts`:

```ts
parseMagazinePath(relativePath: string): MagazineIssueParse
// { magazineName, issueDate, precision, issueNumber, issueVolume, kind, label, sortKey }
```

It is code, not a regex preset, because it must turn month names, seasons and weeks into dates, which regex groups cannot express.

**Clean-up before matching:** a browser's duplicate-download suffix (`Wired - March 2024 (1)`) is dropped, underscores become spaces, en and em dashes become hyphens, dot-separated names with no spaces (`Harvard.Business.Review.2026.11`) get spaces, and month names written together (`NovemberDecember`, `JanFeb`) are split into a range.

**Magazine name:** the nearest folder that is not a year folder (`2024`), a specials folder (`Specials`, `Annuals`) or an `Issues` folder, with any trailing year removed (`Wired 2024` gives `Wired`). A folder wins over the file name, so one folder always means one magazine even when file names vary (`HBR - Jan` and `Harvard Business Review - Feb`). Files at the library root take the text before the first date, number or kind token (`Wired - 2024-03` gives `Wired`).

**Order of matching:** issue numbers are taken out first, so `No. 3 2024` and `No. 3-2024` are issue 3 of 2024 rather than March. Then the first date pattern in the table below wins; a match that is not a real date (month 13, 30 February, week 53 of a 52-week year) is skipped rather than taken. A month with no year (`Wired/2024/March`) takes the year from the nearest year folder, and a file with no date at all inside a year folder gets that year. Last, when nothing finer than a year was found, a bare number ending the name is the issue number (`Private Eye 1617`).

**Date and number tokens recognised in phase 1:**

| Pattern                                                    | Example                                                                 | Result                                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| ISO year-month, any separator                              | `2024-03`, `2024.03`, `2024_03`                                         | 2024-03, month                                                                         |
| ISO date                                                   | `2024-03-15`                                                            | 2024-03-15, day                                                                        |
| Month-year numeric                                         | `03.2024`, `3-2024`, `12.1997`                                          | month; a first number over 12 is an issue number in that year (`25-2024`)              |
| Day-month-year numeric                                     | `25.03.2024`                                                            | day; day first (UK and European order) unless only month first is valid (`03-25-2024`) |
| Day and month name                                         | `25 March 2024`, `March 25, 2024`                                       | day                                                                                    |
| Month name and year (English, full or short), either order | `March 2024`, `Mar 2024`, `2024 March`                                  | month                                                                                  |
| Month range                                                | `Jan-Feb 2024`, `July & August 2024`, `NovemberDecember 2026`           | first month, label keeps the range (`November-December 2026`)                          |
| Season                                                     | `Spring 2024`, `Winter 2023-24`                                         | season (spring 03, summer 06, autumn or fall 09; winter Y 01, winter Y-Y+1 12 of Y)    |
| Quarter                                                    | `Q2 2024`                                                               | quarter                                                                                |
| ISO or written week                                        | `2024-W12`, `Week 12 2024`                                              | Monday of that week, week                                                              |
| Year only                                                  | `Wired 2024`                                                            | year                                                                                   |
| Number                                                     | `#142`, `No. 142`, `Issue 142`, `Nr. 142`, `Private Eye 1617`           | issue number                                                                           |
| Volume and number                                          | `Vol. 5 No. 3`                                                          | volume 5, number 3                                                                     |
| Kind markers                                               | `Special`, `Annual`, `Yearbook`, `Best of`, `Compilation`, `Supplement` | kind                                                                                   |

Known ambiguities, resolved toward the commoner meaning: `03-2024` is March 2024, not issue 3 (write `No. 3-2024` for an issue); a magazine whose name starts with a year (`2000 AD`) needs a full date in its file names, or the year in its name is read as the issue year (phase 2 can learn the name from the folder and ignore it).

Month names live in a data table, so other languages are a data change (phase 2). A file that yields no date and no number still joins its magazine, with no sort key, and sorts last.

**Where it plugs in:** in `readCandidateFiles` (`scanner.service.ts`), for magazine libraries only, the parse result becomes a metadata source ranked first. It sets title (`{magazine} - {label}`), series name, series index (D3), published date and year (first day of the period), and is persisted next to the existing `comicMetadataRepository.upsert` call in `MetadataService.persistBookMetadata`. Rows with `source = 'manual'` are never overwritten by a scan.

A reapply job, modelled on `regex-metadata-reapply.service.ts`, re-parses a magazine library without a full rescan when the parser improves.

**Reference file.** `Harvard_Business_Review_-_NovemberDecember_2026.pdf` (44 MB, 148 pages, 612 x 756 pt, about 0.81 wide to tall):

- The file name is the only source: the PDF has no title, author or publisher, was re-saved by PyPDF2, and its XMP holds only `xmp:CreateDate` (14 Oct 2026), which is when the file was made, not the issue date. Never use creation dates as issue dates.
- It has a real text layer (embedded fonts, text on most pages), and the cover text reads "November-December 2026". Search inside issues and a cover-text date fallback are possible with `pdftotext`, which the Docker image already ships.
- No bookmarks and no page labels, so per-issue article contents must come from the contents page text, not the PDF outline.
- Expected parse: magazine `Harvard Business Review`, issue date `2026-11-01`, precision month, label `November-December 2026`, sort key `2026.1100`.

### D5. API

- Library create and update DTOs accept `contentType` (`@IsIn`), create only.
- `POST /api/v1/libraries/magazine-issues/preview` takes the chosen folders, samples a few real files from them and returns their parse results, for the library creator's preview.
- Book card payloads gain `magazineIssue?: { label, kind, date, precision, number }`, filled in `assemble-book-cards.ts` with one batched query per page (no per-card queries).
- Series books: the magazine page needs `seriesIndex` descending; add a direction parameter if the existing DTO lacks one.
- Issue editor (phase 2): `PUT /api/v1/books/:id/magazine-issue` stores an issue edited by hand and `DELETE` on the same path hands it back to its file (see "Issue editor" below).
- Possible gaps (phase 2): `GET /api/v1/series/:id/issue-gaps` (optional `libraryId`) returns `{ issueGaps: { count, gaps: [{ year, count, firstLabel, lastLabel }] } | null }`, null for a book series or a run with nothing to go by. The page asks for it only while its "Possible gaps" switch is on (see "Possible gaps" below).

### D6. Web UI (phase 1)

- **Library creator:** first question "What's in this library?" with Books or Magazines. Magazines applies the D1 defaults and shows a parse preview of a few real files from the chosen folder.
- **Library page:** collapsed by default, so one card per magazine using `CollapsedSeriesCard`. The card shows the latest issue's cover and an issue count. Verify which member the collapsed card uses for its cover today; it must be the newest issue.
- **Magazine page:** the series detail view in magazine mode (`client/src/features/magazine/`): issues as a cover grid, newest first, grouped under year headers (reusing the media-group header pattern in `SeriesDetailView.vue`), with a year jump bar for long runs.
- **Labels:** `BookCoverCard` shows `magazineIssue.label` in place of the series position token.
- **Cover shape:** add `3/4` to `COVER_ASPECT_RATIOS`, `normalizeCoverAspectRatio`, the row height in `VirtualBookGrid.vue` and the creator's shape picker.

## Built so far (fork)

- **Library:** `libraries.content_type` (`books` | `magazines`), chosen at creation and fixed after. A magazine library is always one issue per file, gets 3/4 cells and the magazine naming pattern, and its page opens collapsed by magazine, sorted by magazine then newest issue.
- **Scan:** the path parser (D4) runs for every file in a magazine library. It sets title, series (the magazine), series index (the date sort key) and published date, and stores the issue in `magazine_metadata` (`source = 'path'`; a `manual` row is never overwritten).
- **Cards and pages:** book cards, list rows and the details tab show the issue label ("Nov-Dec 2026" on the cover badge, "November-December 2026" in text) and never the sort key. Generated placeholder covers drop the series number for issues. The magazine's series page counts issues, leads with the latest issue and lists newest first, and says "Issues" where a series says "Books". In issue order (either direction) its grid is headed by year, each with an issue count, inside the media group or without it (`IssueYearSections` in `client/src/features/magazine/`); the year is the issue date's, else the published year. An undated issue sits under the year of the issues on both sides of it, and anywhere else (between two years, or a run with no dates at all) under its own "Undated" heading rather than a guessed year; a magazine with no dated issue gets no headings. The Series browse card and row count issues too (the list sends `isMagazine`) and show a magazine's newest covers, latest in front: `fetchCoverBookIds` in `server/src/modules/series/series.repository.ts` ranks a magazine's issues newest first in SQL and keeps nine per series, so a run longer than the 400 members the ladder reads still leads with its latest issue. Gap detection is off for magazine series. The collapsed magazine card in the library stacks its four newest issues, latest in front: for a magazine library the collapsed query ranks each run newest first, in the same order that picks its latest issue, so a long run never shows its oldest covers (`server/test/magazine-library.e2e-spec.ts`). The card shows a newspaper badge, and on hover names the magazine and its issue count. In every library the stack style now carries the same badges and hover overlay as the other series styles, and a stack whose covers all fail to load shows generated covers titled with the series name. On an issue's page the discovery shelf says "More Issues" and "Similar Magazines", and its issue covers carry no series number. Similar Magazines lists other magazines only, each once as its closest issue; the issue's own magazine is left out in the query, with an HNSW iterative scan (pgvector 0.8) so a long run of one magazine cannot use up the nearest rows. Recommendations never cross library kinds: a book is not offered as like an issue, nor an issue as like a book.
- **Issue labels beyond the cards:** every surface that names a book's place in its series names an issue by its label instead of its sort key. The table view's "#" column shows the short label ("Nov-Dec 2026") and cannot be edited for an issue, since the key follows the issue date. Reading history rows read "Wired · November-December 2026" and their generated covers carry no number (the history list sends `issueLabel`). The command palette's book results name the issue the way list rows do. The comic reader's next-issue card shows the issue's title alone (the next-book response sends `issueLabel`). OPDS entries title their series link "Wired · November-December 2026". Kobo gets the label as the series `Number` the device shows and keeps the date key as `NumberFloat`, which it sorts by. The label is part of the Kobo metadata hash only for issues, so devices pick up the change for issues and every other book keeps the hash it was synced with. Counts say issues in a magazine library too: the library header ("1,048 issues", "5 of 1,048 issues"), the collapsed table row (with a newspaper icon) and the command palette's magazine result. Dashboard shelves and author pages put each issue on its card too (`BookReadService.attachMagazineIssues`), so their cover badges read "31 Jan 2025" like the series page. The KOReader plugin's catalog gets `issueLabel` on list items, the book detail, its series members and the issues around it, and shows it in series lines ("Wired · March 1991"), the detail kicker ("March 1991 · Wired") and the series page's "Up next" line; an issue's grid title drops the number, the series list groups issues by year, and an issue gets no reading path on its detail page, since a path of date keys means nothing. The plugin's Lua specs for this were written without LuaJIT on hand and have not been run.
- **Year jump bar:** a magazine in issue order with three or more dated years gets a row of years in the page's sticky toolbar, in the page's order. The first page of the listing carries year runs for the whole run (`issueYears` on the series books response, `{ year, start, count }` over every issue, from one query that reads only each issue's year in the page's own order: `findIssueYears` in `server/src/modules/series/series.repository.ts`), so the bar and each heading's issue count cover issues not loaded yet. One run rule serves both ends: `issueYearRuns` in `packages/types/src/magazine.ts`. Picking a year loads every page through that year's first issue and 100 more, four pages at a time, then puts its heading under the toolbar in one jump (a smooth scroll would start loading every cover on the way); the year in view stays highlighted as the page scrolls. A run longer than 20,000 issues gets no bar rather than a long query. The page asks for the runs (`withIssueYears=true`) only with its own first page, and names no direction on that request unless the reader chose one: the server lists a magazine in issue order newest first by default and says which direction it used (`order` on the response), so opening a magazine costs one listing request and one year query, where it used to load the first page oldest first and then again newest first, twice over with the header's lead issue. The bar is left out while the page groups by media and more than one group shows, since the runs index the whole listing, and deleting an issue on the page shifts the runs to match.
- **Parse preview:** in the library creator, a magazine library's Folders step shows "How issues will read": up to eight real files from the chosen folders, each with the magazine and issue label a scan would give it, a badge for a special, annual, compilation or supplement, and a warning for a file that names no date or number (it would sort last). `POST /api/v1/libraries/magazine-issues/preview` (manage libraries permission) takes the folders, skips any outside the browse root or not readable, shares the eight samples among the rest, and reads at most 5,000 directory entries per folder, taking each subfolder's first and last file by name before any third (`server/src/modules/library/library-file-sample.ts`). It reads paths only, so a date that a comic archive's page folder adds at scan is not shown.
- **More Issues shelf:** an issue's shelf holds the issues around it rather than the start of the run: up to 25 on each side in series order, taking more from one side near either end, so Vol. 285, the last issue, shows the 50 issues before it. `findSeriesBooks` ranks the run with `row_number()` in SQL and reads only that window (100 rows each side, so folding editions of one work still leaves 25), so a long run is never read whole. The open issue keeps its place on the shelf, marked by a bar under its cover, and the shelf opens scrolled sideways to put it in the middle without moving the page. A short run shows every issue. Book series keep their shelf of the first 50 books, without the open book, as upstream has it.
- **Rename and sort:** `{issue}` (sortable: `2026-11 November-December`, `2024 Q2`, `2024 #25`) and `{issueLabel}` tokens, available to every naming path (rename, bulk rename, move, download, OPDS, KOReader) through `patternMagazineIssue` in `server/src/db/book-pattern-magazine.ts`. Default pattern `<{series}|Unknown Magazine>/<{year}/><{series} - ><{issue}|{originalFilename}>`. The library menu offers "Rename and sort issue files", which opens Bulk Rename on that library; it needs file renaming turned on for the library first, and the menu says so until it is.
- **Reader:** a PDF that is a magazine issue opens with a magazine profile under the reader's own per-book changes: one page at a time, fit to page, and on a wide screen the cover alone followed by facing pages (EmbedPDF `even` spread). Settings changed while reading an issue are saved for that issue as before.
- **Comic archive issues (CBR, CBZ, CB7):** they scan like PDFs (Nintendo Power `Volume 01.cbr` gives "Vol. 1", sort key `1`; volume runs carry no date). Scan groups often put a credit page that starts with a symbol and holds no page number (`-x-x-retromags-x-x-.jpg`) ahead of the first page; `coverFirst` in `server/src/common/archive-entry-sort.ts` passes over it, and an image named `cover`, `front` or `folder` wins wherever it sorts. Covers use that rule; the reader's page order stays as it was, so saved positions still point at the same pages. `GET /cbz/files/:fileId/page-count` adds `coverPage` when the cover is not page 0. A comic issue opens in the comic reader with the magazine profile (paginated, fit to page, two pages on a wide screen, cover alone; `shifted` alignment when a credit page comes first) and, with no saved position, on the cover page. On the magazine's series page CBZ/CBR issues sit in the one Issues group with the PDFs, not under Comics.
- **Dates from inside an archive:** when the path gives no date finer than a year, the scan reads the file list of a CBZ/CBR (never a page) and parses the folder that holds the cover page: `nintendo_power_022_-_1991_mar/` makes Vol. 22 "March 1991 Vol. 22", published 1991-03-01. A year-only folder name is ignored (it is as likely the scan year), and one that disagrees with the path's year folder too. The row is stored with `source = 'embedded'`. When the path numbers the issue, the number keeps the order (series index `22`), so a run where only some files carry a date (Nintendo Power's PDFs and strategy guides have none) still sorts as one run; an issue the path neither dates nor numbers is ordered by the folder date. For the same reason `{issue}` leaves such a date out (`Vol. 22`, with the `{year}` folder still applied), so a renamed file reads back to the same date and order. The details tab shows the date without the number ("March 1991"). CB7 is not read (listing it means loading the whole archive). A scan only re-reads files that changed, so issues already in a library get their dates when their files change or the library is re-read.
- **Re-read issue details:** the library menu of a magazine library offers "Re-read issue details" to people who can manage libraries, so a better issue parser reaches the issues already there. It runs the path rules job (`POST /scanner/libraries/:id/reapply-regex-metadata`, the same endpoint, permission and progress as "apply path rules"), which in a magazine library parses each issue's path and, for a CBZ/CBR without a finer date, its archive folders. It writes only the issue fields (title, series, series index, published date and the `magazine_metadata` row) and never reads embedded metadata, so nothing else on the book changes; a `manual` row stays as it is, and a row is counted as updated only when one of its stored values changes. A missing file is reported as unreadable. Progress shows in one toast and on the menu item ("Re-reading issues: 40 of 118"), and the library refreshes when it ends. Library path rules, if saved, still apply to files the issue parser cannot read.

- **Issue editor (phase 2):** people who can edit a magazine library's metadata get a pencil on the Issue row of an issue's details tab. The row now shows for every file in a magazine library, with "-" when its name gave no issue. The dialog edits the date at its own precision (none, day, ISO week, month, season, including a winter that runs into the next year, quarter or year), the number and volume (whole numbers), the kind and an optional label, and shows what the issue will be called; an empty label follows the facts. `PUT /api/v1/books/:id/magazine-issue` (edit metadata permission and editor access; magazine libraries only; a date must start its period) stores the row with `source = 'manual'` in the same transaction as the book fields that follow the issue, through the book's own metadata save, so locks, file writes and renames apply as for any edit: the series index always, unless locked, and the title and published date only while they still read what the previous issue gave them. An edited issue sorts by its date when another issue of its magazine does, and otherwise keeps sorting by number when it did, so a run ordered by volume (Nintendo Power) keeps its order when one issue gains a date. Scans, rescans of a changed file and "Re-read issue details" keep a hand-edited issue and apply it again instead of reading the file (`handEditedIssue` in `server/src/modules/metadata/metadata.service.ts`), and `{issue}` names it in the order its series index records. "Use file name" (`DELETE` on the same path) drops the edit and reads the issue from its file again; when the file cannot be read, the edit is put back and the dialog says so. `server/test/magazine-issue-edit.e2e-spec.ts` covers an edit, a rescan of the changed file and a reset with real scans.
- **Possible gaps (phase 2):** a magazine's page has a "Possible gaps" switch beside "Group by media", off until someone turns it on and remembered in the browser. On, it asks `GET /series/:id/issue-gaps` and shows a panel above the issues: "168 issues may be missing", a note that these are worked out from the issues at hand and are leads to check, not a definitive list, and each stretch ("Vol. 100 to Vol. 267 · 168", "April 1997"), twelve at first with "Show all". In issue order each year heading notes its own ("2 possibly missing", naming them on hover) when one grid shows every issue. The rules (`server/src/modules/magazine/lib/magazine-issue-gaps.ts`) lean towards saying nothing: only regular issues count, so a special neither fills nor opens a gap; nothing is named before the first issue or after the latest; a run ordered by number (Nintendo Power's volumes) is read by its numbers, one line per volume when issues carry volume and number, and a hole of more than 1,000 reads as a renumbering; a run ordered by date needs four dated issues and reads its rhythm from them (month, two months, season, quarter, year, week, or day; a weekly dated by day counts in weeks, so an issue out a day early still fills its week; issues all dated the 1st read as monthly; a yearly with issue numbers is read as "2024 #3"). A hole is named only when a step repeats three times within six issues on one side of it, taking the larger step when the two sides differ, so a move from every two months to monthly names nothing. A double issue ("July-August 2020") covers both its months. The server reads up to 20,000 issues of one run, lists 100 stretches and counts them all; a run past that limit gets no gaps. Specials, annuals, compilations and supplements now sit in their own "Specials and extras" row under each year, whether or not the switch is on.

Upstream syncs: the fork's migrations sit after upstream's, so upstream's file names never change. When upstream adds migrations, the journal conflicts: take upstream's journal and snapshots, run `pnpm db:generate` on the merged schema, check its SQL matches the fork's migration, keep the fork's SQL file (renamed to the new number) and the generated snapshot, and keep the generated timestamp so the journal stays strictly increasing (`migration-journal.test.ts`). The fork's SQL must not change: `db:migrate` moves an applied migration's ledger timestamp to the journal's by hash, and Drizzle applies only migrations newer than the newest ledger timestamp. So a database that already has the fork's migration must take upstream's new ones first: migrate once with the fork entry's old timestamp in the journal, restore the journal, then migrate again. The hash is of the file's bytes, so a CRLF checkout on Windows hashes differently from the LF file Drizzle Kit wrote; check the ledger row's hash before the second run. Done on 2026-12-07 for upstream's 0179 and 0180.

Local Windows dev notes: library folders are POSIX paths (`/Users/<name>/...` resolves on the current drive), and PDF covers need Poppler's `pdftoppm` on `PATH`; without it every PDF falls back to a generated cover. A truncated PDF (Poppler reports no trailer) also gets a generated cover; four Nintendo Power PDFs in the test folder are like this. CBR and CB7 need no external tools (node-unrar-js and 7z-wasm).

Scale check (2026-12-07, dev machine, local Postgres): a synthetic weekly of 1,043 one-page PDFs dated 2005 to 2024 (`Scale Weekly/<year>/Scale Weekly - <yyyy-mm-dd>.pdf`), plus five later copies for rescans, in its own magazine library.

- **Scan:** 1,043 issues in 162 s. The first ~45 s write few books, then 8 to 10 a second. A full scan does not record folder snapshots (upstream), so the first incremental rescan after it reads every file again (63 s for 1,048); later rescans skip unchanged folders (69 ms).
- **Library page:** the collapsed listing takes 196 ms median, the flat listing 63 ms for 100 cards. About 120 ms of the collapsed time is Postgres JIT compiling the window-function query (the planner's cost passes `jit_above_cost`); with `SET jit = off` the same query runs in about 40 ms. Upstream leaves JIT on, so this is left as it is for now (see Technical questions).
- **Magazine page:** 50 issues a page, 53 ms for the first page and 54 ms for the last (page 20), and the year headings hold across all 20 years. The first page with year runs for all 1,048 issues answers in 79 ms. Scrolling to the end loads all 1,048 issues and leaves about 46,000 DOM nodes, because the series grid is not virtualized (upstream).
- **Series browse:** 47 ms median for the first 50 series. Before the fix above, its card for a long run showed the oldest covers the ladder reached (Scale Weekly showed early 2005; Nintendo Power showed 1994).
- **Label slip (fixed):** the library header counted "books" in a magazine library, as did the collapsed table row and the command palette's magazine result; all three now count issues.

Not built yet: next issue at the last page of the PDF reader, XMP/ComicInfo issue facts, and the rest of phase 2 below.

## Phases

**Phase 1, 5-star (MVP).** D1 to D6, plus: excluding magazine libraries from gap detection and series totals; a public-domain fixture set and an E2E scan-browse-read test; parser table tests (60+ real-world names); a 1,000-issue synthetic magazine to check scan time and paging; `docs/` guide for folder layouts.

**Phase 2, 7-star.** Issue kinds shown as their own row per year and kept out of gaps (built); gaps by cadence (monthly, bi-monthly, quarterly, weekly inferred from dates; built as opt-in "Possible gaps"); PDF XMP `prism:issn`, `prism:coverDate`, `prism:volume`, `prism:number`, `prism:publicationName` and ComicInfo `Year`/`Month` and `Format`; an issue editor on the book page (`source = 'manual'`, built); magazine libraries hidden from stats by default, building on library visibility; filters and smart scopes on issue date and kind; more month-name languages; a cover-text date fallback (`pdftotext` on page 1) for files whose names carry no date; relabelling a magazine whose issues are all dated the 1st (LazyLibrarian's `YYYY-MM-DD` habit) as monthly.

**Phase 3, 9-star.** Reader: two-page spreads with the cover alone, fit to width, thumbnail grid, "next issue" at the last page, no crashes on large files (upstream bug #1137). One OPDS feed per magazine, one Kobo collection per magazine, a magazine shelf in the KOReader plugin. Follow a magazine through Book Requests so new issues are filed automatically.

**Phase 4, 10-star.** Cover wall per magazine, continue reading per magazine, search inside issues, article contents per issue, loose articles attached to a magazine, an ISSN metadata provider (external provider container).

## Risks

- **Global series names.** A magazine and a book series with the same name share one series record. Library pages filter by library, so the magazine shelf is unaffected; the series detail page would mix them. Fix later with a series kind if it happens in practice.
- **Sort key leaks.** Any surface not covered by the label override would show `2024.0300`. Covered: cards, list rows, details tab, quick view, series header, generated covers, the table view, reading history, the command palette, the comic reader's next-issue card, OPDS and Kobo (checked 2026-12-07). Dashboard shelves and author pages were added 2026-12-07, and the KOReader plugin's catalog the same day (it still sorts by the key, which is right; its specs for the change are not yet run). The metadata editor and bulk edit show the raw key on purpose, as the field they edit.
- **Upstream churn** in the scanner and series code. Keep hooks small and covered by tests so sync conflicts are obvious.

## Open questions

1. Real folder and file names from the collection this is for. One so far (the reference file above); more examples, especially specials and anything with an issue number, would sharpen the parser tests.
2. Languages of month names to support beyond English.
3. File formats in the collection: mostly PDF, or CBZ and EPUB too.

## Technical questions

1. **Postgres JIT (left on, 2026-12-07).** JIT compiles a query's expressions to machine code before running it. That pays off on CPU-heavy queries over millions of rows, but the compile is paid on every run and never cached, and the planner turns it on from its cost estimate (`jit_above_cost`, default 100,000), which sorts and window functions inflate. The collapsed listing of the 1,043-issue library crosses that line: its plan shows 187 compiled functions and 124 ms of JIT (100 ms of it emitting code; inlining and optimization did not run) in a 189 ms query that takes about 40 ms without JIT. BookOrbit's queries read pages through indexes over tens of thousands of books at most, below where JIT tends to help. JIT is optional: turning it off never changes results. Choices:
   - Off for the database: `-c jit=off` on the Postgres command in the compose file. No app code changes, so no upstream conflict. Time the stats and library pages before and after, since whole-library aggregates are the queries that could get slower.
   - Raise `jit_above_cost` (to about 1,000,000) so JIT runs only for very heavy queries.
   - Leave it on, as upstream does: the collapsed listing stays near 200 ms on a 1,000-issue library.
