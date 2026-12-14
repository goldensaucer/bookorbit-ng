# Newspapers

Status: design and first phase, on the fork's `magazines` branch. Fork-only, like [Magazines](MAGAZINES.md), which this builds on: read its D1 to D6 first.

## Goal

A third kind of library, Newspapers, beside Books and Magazines. A newspaper is a title whose files are dated issues, like a magazine, so it shares the issue machinery. It differs where a daily differs from a monthly: an issue is a day, a title has 300 or more issues a year, one day can have several files, and a paper skips fixed weekdays.

## N1. One notion inside: a periodical library

Upstream calls a magazine's series a "periodical". Here the word names the library: a **periodical library** is one whose every file is a dated issue of a title. Magazines and newspapers are its two kinds. Nobody sees the word; they see "Magazines" and "Newspapers".

- `libraries.content_type` gains the value `newspapers` (`LIBRARY_CONTENT_TYPES`, check `libraries_content_type_chk`). Chosen at creation and fixed after, as today.
- `packages/types/src/magazine.ts` adds `PERIODICAL_LIBRARY_CONTENT_TYPES`, `isPeriodicalLibrary(contentType)` and `periodicalKindOf(contentType)`, which gives `'magazine'`, `'newspaper'` or null. The server has the same test for SQL (`server/src/db/periodical-library-sql.ts`).
- The table stays `magazine_metadata` and every API field keeps its name (`magazineIssue`, `isMagazine`, `/magazine-issue`). A newspaper issue is a row there like any other. Most of the app already tells an issue by that row and not by the library, so cards, list rows, labels, readers, OPDS, Kobo and KOReader treat a newspaper issue as an issue with no change.

Shared by both kinds (the comparison becomes `isPeriodicalLibrary`):

| Where                                                        | What is shared                                                                               |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `scanner.service.ts` (scan, one file, after a move)          | Every file is read as an issue from its path before any path rule or file source.            |
| `regex-metadata-reapply.service.ts`                          | "Re-read issue details".                                                                     |
| `library.service.ts` create                                  | One issue per file, locked. A default file pattern.                                          |
| `magazine-metadata.repository.ts` `isInMagazineLibrary`      | The issue editor and "Use file name" work on any issue.                                      |
| `book.repository.ts` collapsed listing, `series.repository`  | A title's card leads with its newest issues.                                                 |
| `discovery.repository.ts`                                    | Issues stay out of book discovery.                                                           |
| `recommendation.repository.ts`                               | An issue's shelf lists other titles, each once. Kinds never cross: the query compares types. |
| Client: `HomeView.vue`, `DetailsTab.vue`, the library editor | Collapsed by title, newest first, counts say "issues", the issue row and its editor.         |

Kept as a direct comparison, because the two kinds differ there: the reading defaults (N2.1), the title's page (N2.2), possible gaps (N2.4), wording (N2.5) and a new library's defaults (N2.6).

## N2. Where newspapers differ

### N2.1 Reading names

A newspaper issue is a day. What the existing parser does with newspaper names, checked on 2026-12-14 by running `parseMagazinePath` over them:

| Name                                                                              | Read today as              | For a newspaper   |
| --------------------------------------------------------------------------------- | -------------------------- | ----------------- |
| `The Guardian/2025/11/The Guardian - 2025-11-08.pdf`                              | 8 November 2025, day       | the same          |
| `The Guardian/Guardian_20251108.pdf`, `TheTimes-20251108.pdf`, `20251108.pdf`     | 8 November 2025, day       | the same          |
| `The Guardian/2025/11/08.pdf`, `2025/November/08.pdf`, `NYT/2025/11/08/NYT.pdf`   | 8 November 2025, day       | the same          |
| `The Guardian - Saturday 8 November 2025.pdf`, `Le Monde du 8 novembre 2025.pdf`  | 8 November 2025, day       | the same          |
| `08-11-2025`, `08.11.2025`                                                        | 8 November, day first      | the same          |
| `11-13-2025`                                                                      | 13 November (only fit)     | the same          |
| `2024-03`                                                                         | March 2024                 | the same          |
| `2024-03` beside a `2024-13` and a `2024-14`                                      | issue 3 of 2024 (proof)    | **March 2024**    |
| `The Guardian/2025/11.pdf` (a number below a year folder)                         | issue 11 of 2025           | **November 2025** |
| `2025-07-08` beside names like `2025-09`                                          | can settle as July-August  | **8 July 2025**   |
| `The Times/2025/1108.pdf`                                                         | issue 1108 of 2025         | **8 November**    |
| `Guardian 08112025.pdf` (day, month, year run together)                           | nothing                    | **8 November**    |
| `Guardian_251108.pdf`, `Guardian_081125.pdf` (six digits)                         | nothing                    | see item 5 below  |
| `The Observer - No. 11234 - 2025-11-09.pdf`                                       | 9 November 2025, No. 11234 | the same          |
| `... 2025-11-08 - Sport.pdf`, `... (Evening Edition).pdf`, `... Late Edition.pdf` | 8 November 2025, no more   | see N2.3          |

So the reader already reads a day wherever a name gives one. The newspaper layer is small, and is a second argument to the same parser (`parseMagazinePath(path, proven, 'newspaper')`), not a second parser:

1. **A date, never an issue number, for a name that reads two ways.** The fixed answers become month for a lone number beside a year or below a year folder, and day for `YYYY-NN-NN`. What a title's other names prove still counts for the order of day and month (`03-05-2024` is 5 March beside a `03-25-2024`), and for nothing else: a `2024-13` no longer turns `2024-03` into issue 3, and `2025-07-08` is never July-August.
2. **A name only one reading fits keeps it.** `25-2024` is still issue 25 of 2024, and a printed number (`No. 11234`) is still the issue's number beside its date. Newspapers carry numbers; the rule is about what to assume, not about dropping what is written.
3. **Four digits below a year folder are a month and day** (`2025/1108.pdf`), when they make a real day; the day first when only that fits (`2025/2511.pdf`).
4. **Eight digits that are not year-month-day are day-month-year** (`08112025`), read as `08-11-2025`, so the day comes first unless the title's other names prove the month does.
5. **Six digits are read only where something proves their order** (built in phase 2). `251108` is 8 November 2025 or 25 November 2008, so alone it gives no date: the file joins its title undated, sorts last, and the New library preview warns about it. It is read when:
   - a year folder above it gives the year (`1987/870412.pdf` is 12 April 1987, `1987/120487.pdf` 12 April 1987 with the day first), or
   - only one order makes a real day (`871104` has no day 87), or
   - the title's other six-digit names settle the order. A name only one order fits proves it for every name of the title, unless another name proves the opposite. Otherwise the order is the one under which the title's days read as a run while the other order's do not: at least four different days, usually no more than a month apart, three gaps in four close to the usual gap. Five names `251103` to `251107` are five days running of November 2025, or the 25th of November in five different years, so they are November 2025.

   Names that leave the order open stay undated. Three names are too few. A monthly named by its first day can stay open however many names there are: `210101`, `210201` and so on are the first days of the months of 2021, or the 21st of each month of 2001, and nothing in the names says which. Such a title needs a year folder, a four-digit year, or one name that only one order fits. A six-digit run is left alone where it follows `No.`, `Nr`, `#`, `Issue` or `Vol`, where a year or a longer number stands in the same name, and where the name has more than one such run.

   The order is settled for a title from the names in its folder each time the title is scanned, so files that were added before there were enough names get their day at the next scan, or from "Re-read issue details".

   With the year last, day and month are settled like `08-11-2025`: the day first unless the title's names prove the month. A two-digit year is the latest year ending in those digits that is not in the future.

Weeks, seasons, double issues and kinds are read as for a magazine: a weekly paper named `2025-W45` is a week, `8-14 Nov 2025` a double issue.

### N2.2 Volume: year, then month

A daily of thirty years is about 11,000 issues in one title. What a title's page asks for today, and what breaks:

| Request                                     | Today                                                                                      | With 11,000 issues                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Listing (`findBookIds`)                     | 50 a page by offset, each page added to the grid                                           | Fine per request; the grid is not virtualized, so it grows |
| Year runs (`findIssueYears`)                | One row per issue, the whole run, with the first page                                      | 11,000 rows to draw a year bar                             |
| Year jump (`loadThrough`)                   | Loads every page from the top through the year picked                                      | 2010 is 100 requests and 5,000 cards                       |
| Series detail (`findDetail`)                | Every member's index, unit and status, on every page request (upstream, for book gaps)     | 11,000 rows a request; measured below                      |
| Which series are periodicals                | Distinct over every member that has an issue row                                           | Reads the whole run to answer yes                          |
| "Edit series"                               | Loads every page into the grid first                                                       | The whole run                                              |
| Possible gaps, dates from covers            | Up to 20,000 rows, only when asked                                                         | Bounded already; see N2.4                                  |
| Lead issue, More Issues shelf, series cards | A few rows, ranked in SQL                                                                  | Fine                                                       |
| Collapsed card in the library               | A window over the library's rows (upstream's design; the same cost as books of that count) | Measured below                                             |

Proposal: **a newspaper's page lists one month at a time.**

- The page opens on the title's latest month. Above the grid sits a row of years and, under it, the twelve months of the year in view, each with its issue count and dimmed when empty, with "Undated" at the end when there are any. Older and newer buttons step a month. Picking a year opens its latest month.
- One request opens the page: `GET /series/:id/books?withIssueMonths=true` answers, for a newspaper, with `issueMonths` (a count per month over the whole run, grouped in SQL: twelve rows a year), the month it listed (`issuePeriod`) and that month's issues. Later requests name the month: `issuePeriod=2025-10`, or `undated`. A month has at most 31 days, so a month of four files a day is 124 cards; past 50 the existing paging continues inside the month.
- The grid therefore never holds more than one month, a jump is one request, and "Edit series" reaches one month. A magazine's page is unchanged: it still lists the whole run under year headings, and never gets `issueMonths`.
- Sorting by title or date added sorts inside the month in view.

The collapsed card and the Series browse card are shared with magazines and already rank in SQL and keep four and nine covers.

### N2.3 Several files for one day

Editions (morning, evening, a regional one) and sections or supplements (Sport, a weekend magazine) give several files one date. Today they would all read "8 November 2025", share one sort key and sit in the order they were added.

Built in the second phase, for newspaper libraries only. A magazine's name is read as before and never gets an edition.

- **Stored** as a new column, `magazine_metadata.issue_edition` (`varchar(60)`, null, migration `0189_add_magazine_issue_edition`): the words after the date in a newspaper's file name as they are written, less the paper's own name (`Sport`, `Evening Edition`, `Late Edition`, `Scotland`, `Christmas Special`). More than ten words after the date are a headline, not an edition, and are not kept. It has to be a fact of its own and not part of the label, because a rename builds the file name from the facts: a label alone would be lost, and two files of one day would be renamed onto each other.
- **Kind** says what the file is, with the kinds there are. It is `supplement` when the edition has a word from a short fixed list (sport, sports, business, money, finance, review, travel, culture, arts, magazine, puzzles, property, motoring, supplement, section, pullout). Otherwise it is what the magazine rules read from the name (`special` for a "Christmas Special"), which leaves `regular` for any other edition of the paper.
- **Ordered** by day, then inside the day: the paper with no edition name, then named editions A to Z, then supplements A to Z. The series index has no room for this (its fraction is four digits by rule, D3), so it is a tie-break after the index, read from the stored kind and edition, in the title's listing and in the covers on the title's card. An issue with no edition is not moved by it, so a magazine's order is as it was.
- **Labelled** "8 November 2025 · Sport". `{issue}` gives `2025-11-08 Sport`. The kind word joins the file name only when the edition does not say it already (`2025-11-08 Racing Supplement`, and `2025-11-08 Christmas Special` once, not twice). A file named this way reads back to the same day, kind and edition.
- **Shown** as one card each (the user's choice, N3), beside the paper of its day. Under year headings a magazine's specials sit in a row of their own, "Specials and extras"; an issue with an edition stays in the run instead, so a day's supplement is not parted from its paper.

A file named by its day below a month folder may carry its edition too (`2025/11/08 Sport.pdf`, `2025/1108 Sport.pdf`). A person can set or clear the edition in the issue editor, which offers the field for newspaper issues only: letters, digits, spaces and `& ' . , + -`, with at least one letter, up to 60 characters. The server refuses an edition for an issue outside a newspaper library (400).

### N2.4 Possible gaps

The magazine rules read a rhythm and name what breaks it. Run over a Monday to Saturday daily of 2025 they name 53 missing issues: every Sunday, and Christmas Day. A daily needs its own rule.

Built in the second phase, for a newspaper whose issues come out more often than weekly (a weekly or monthly paper, a paper ordered by number and a title of fewer than four dated issues keep the magazine rules): the weekdays a title appears on are read from its own issues on both sides of each hole, before any day is named missing. The switch reads "Possible gaps" as for a magazine, with its own hint and its own caution under the count.

- A hole is a run of days with no issue between two days that have one. On each side of it, a weekday counts as a publishing day when the title has an issue on at least half of that weekday's dates in the six weeks next to the hole. A side can say so only where those six weeks, cut to the title's own run, hold at least three dates of that weekday. Where both sides can say, both must agree, so a paper that added a Sunday edition shows no missing Sundays before the change; where only one side can say, that side decides; where neither can, the day is not named.
- A missing day is named only on a publishing weekday. A Monday to Saturday paper has no missing Sundays. A day every paper skips (25 December, 1 January) cannot be known from one title's issues: it shows as a single missing day, a lead to check and never a fact.
- A double issue fills every day it covers. Supplements and specials neither fill a day nor make a hole, as for magazines.
- Counts stay bounded as now: one stretch per hole and year, 100 stretches listed, all counted, and a hole of more than 1,000 publishing days reads as a pause, not a gap.

### N2.5 Wording and labels

All in `client/src/locales/en.json`, and no stored label changes:

- "Newspapers" as the library kind, with the hint "One issue per file, a day each, read from the file name". "Newspaper" where a card or row names the kind of a title, "Similar Newspapers" on an issue's shelf. "Issues" stays the word for the files.
- An issue's stored label stays "8 November 2025", as a magazine's day issue has it, so OPDS, Kobo and KOReader need nothing new.
- The weekday is added where it is shown, not stored: proposed on the newspaper's own page, where each card reads "Sat 8 Nov 2025". Whether it shows elsewhere too is the user's choice (N3).

### N2.6 A new newspaper library

| Setting         | Magazines                      | Newspapers                             | Why                                                          |
| --------------- | ------------------------------ | -------------------------------------- | ------------------------------------------------------------ |
| One file a book | locked                         | locked                                 | Shared.                                                      |
| Cover cells     | `3/4`                          | `2/3`                                  | A tabloid or Berliner front page is about 0.65 wide to tall. |
| Icon            | Newspaper                      | ScrollText                             | Magazines keep the Newspaper icon, so the two kinds differ.  |
| File pattern    | `Magazine/2026/Magazine - ...` | `Paper/2025/11/Paper - 2025-11-08.pdf` | 300 files in a year folder is too many; a month holds 31.    |
| Library page    | collapsed by title             | collapsed by title                     | Shared.                                                      |

The month folder needs one new rename token, `{issueMonth}` (`11`), set for an issue dated to a day or a month. The default pattern is `<{series}|Unknown Newspaper>/<{year}/><{issueMonth}/><{series} - ><{issue}|{originalFilename}>`, and a file it writes reads back to the same issue.

## N3. Choices for the user

1. How the files of one day show: a card each, or one card per day. **Answered: a card each.**
2. Whether possible gaps for dailies (the weekday rule) are in the first phase. **Answered: left for phase 2.**
3. Where a day's label carries its weekday. **Answered: on the paper's own page.**
4. Whether a newspaper's supplement sits beside the paper of its day or in the "Specials and extras" row under its year. **Answered: beside its paper.**

## Phases

**Phase 1.** The `newspapers` content type (schema, migration, DTOs, the library editor and the New library preview); `isPeriodicalLibrary` in place of the shared comparisons; the newspaper reading defaults (N2.1); the month-at-a-time page (N2.2); the new library defaults (N2.6); wording; unit tests and an end-to-end scenario over a real scan; a scale check with a year or more of daily issues.

**Phase 2 (built).** Editions and supplements (N2.3). Possible gaps by publishing weekday (N2.4). Six-digit dates settled from a title's other names (N2.1, item 5).

## Scale check (2026-12-14)

**One title of 11,000 daily issues** (thirty years), written straight to the test database, asked through the real HTTP stack in process. Median of seven requests each:

| Request                                                                          | Median |
| -------------------------------------------------------------------------------- | ------ |
| Open the page: the latest month's issues and the count per month                 | 115 ms |
| Jump to a month (June 2010)                                                      | 107 ms |
| A later page inside a month                                                      | 89 ms  |
| The same title listed whole: first page and year runs, as a magazine's page asks | 197 ms |
| The same title listed whole: page 100 of 220                                     | 126 ms |
| Possible gaps (answers null)                                                     | 57 ms  |
| The Series browse list, first page                                               | 190 ms |

So a month-paged page costs one request of about a tenth of a second wherever the reader goes. Listed whole, reaching June 2010 from the top would be about 115 requests and 5,700 cards in the grid. The floor is about 90 ms (a later page inside one month). How much of that is `findDetail` reading the member rows of the whole run was not measured on its own; it is upstream's query and is left as it is.

**In the running app** (dev database on this Windows machine): a Newspapers library made through the creator over a folder of 629 one-page PDFs. One daily of 584 files (Monday to Saturday, January 2024 to 8 November 2025, among them a `Courier_20251107.pdf`, a `2025/1105.pdf`, a `04-11-2025`, a second file for 8 November and one file with no date) and one weekly of 45.

- The creator's preview read the names as the scan then did. The scan added all 629 files in 53 seconds, as two titles, and every dated file got its day.
- The daily's page opens on November 2025 with the month bar, newest first, each card with its weekday. Asked from the signed-in page, median of seven requests: open 33 ms, a jump to March 2024 34 ms, the undated issue 27 ms, possible gaps (null) 12 ms.
- The weekly lists whole under its year, with weekdays and no month bar. A magazine title's page still has its year bar and its Possible gaps switch, and no weekdays.

**After phase 2** the same probe was run twice more over the same 11,000 issues. Possible gaps now does its work for a newspaper and took 117 ms and 70 ms (it reads the run's dates, bounded at 20,000 rows, and found no gap, as it should in a run with every day present). Opening the page took 129 ms and 110 ms, a jump to a month 101 ms and 77 ms, page 100 of the whole listing 129 ms and 114 ms: no change that these runs can show. The whole listing with its year runs, the request a magazine's page makes, took 240 ms and 221 ms against 197 ms before. The order inside a day is two lookups by primary key for each issue being sorted, in the listing and again in the year runs, and that is the likely cause; it was not measured on its own. A month-paged paper sorts one month at a time and does not pay it.

In the running app, with the dev library grown to 637 files (two more files for 8 November, a late edition for 14 October with 15 October taken out, and a second paper of six files named `Post_251103.pdf` to `Post_251107.pdf` and `Post_251107 Sport.pdf`): the daily's page listed its month in 55 ms and answered Possible gaps in 30 ms, naming 15 October 2025 and no Sunday.

## Built so far (phases 1 and 2, uncommitted)

Phase 1:

- The content type, migration `0188_add_newspaper_libraries`, the shared helpers, the reading defaults and the new library defaults, as designed above.
- Month paging: a newspaper's page lists by month only when its run has more than 120 issues (`NEWSPAPER_MONTH_PAGING_MIN_ISSUES`). A shorter run lists whole under year headings, as a magazine does.
- Tests: unit tests beside the code, and `server/test/newspaper-library.e2e-spec.ts` over a real scan.

Phase 2:

- Editions and supplements: migration `0189_add_magazine_issue_edition`, the reading of the words after the date, the kind, the label, the file name, the order inside a day and the editor field, as N2.3 says.
- Possible gaps for a newspaper (`possibleNewspaperIssueGaps`), in place of phase 1's hidden switch and null answer, as N2.4 says.
- Six-digit names (`sixDigitNameOf`, `settleSixDigitOrder`), as N2.1 item 5 says.
- Tests: `newspaper-issue-editions.test.ts`, `newspaper-six-digit-days.test.ts` and `newspaper-issue-gaps.test.ts` beside the code, three more scenarios in the end-to-end file, and client specs for the editor field, the gap panel's wording and the year sections.

## Still open

- The first open of a long paper runs the listing query twice. `findIssueGaps` and `findDetail` still read rows for the whole run.
- "Edit metadata" on a month-paged paper reaches only the month in view.
- The order inside a day holds in a title's listing and on its card. The "More Issues" shelf, OPDS and a library sorted by series index still break a day's tie by book id, and so does the next issue lookup, which can pass over a day's other files.
- The words that make a supplement are a fixed English list. A section named otherwise reads as an edition of the paper until a person sets its kind in the issue editor.
- A day every paper skips (25 December) is named as a possible gap. Six-digit names that leave their order open stay undated, with no prompt that asks the person which pair is the year.
- While a scan adds files to a library page that is open, the new cards arrive one at a time and are not folded into their title's card until the page is loaded again. Seen during the first scan of the new library. That path was not changed here, and whether a magazine library does the same was not checked.
