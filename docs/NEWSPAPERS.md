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

   Names that leave the order open stay undated. Three names are too few. A monthly named by its first day can stay open however many names there are: `210101`, `210201` and so on are the first days of the months of 2021, or the 21st of each month of 2001, and nothing in the names says which. Such a title needs a year folder, a four-digit year, one name that only one order fits, or an answer from the person (below). A six-digit run is left alone where it follows `No.`, `Nr`, `#`, `Issue` or `Vol`, where a year or a longer number stands in the same name, and where the name has more than one such run.

   The order is settled for a title from the names in its folder each time the title is scanned, so files that were added before there were enough names get their day at the next scan, or from "Re-read issue details".

   **The title's page asks** (built in phase 3). While a newspaper has undated files whose six digits read as two different days, its page shows a panel to someone who may edit it: how many such files there are, and one of them read both ways ("Which day is Ledger_210101.pdf?", then "1 January 2021, year first" and "21 January 2001, year last"). Choosing dates that one file as a hand edit (`POST /books/:id/magazine-issue/day-order`), and gives it the title a scan would have. Nothing else is stored: a hand-set day that is one of the two readings of its file's six digits is the title's answer, and the name reader takes it wherever the names themselves prove no order (a name only one order fits still wins). The title's other six-digit files are read again at once, and files added later read the same way. Taking the hand edit back (Reset in the issue editor), or moving its date off both readings, leaves the names open again: the files that followed are read again and lose their day, and the page asks once more.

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
- The grid therefore never holds more than one month, and a jump is one request. "Edit metadata" still reaches the whole title (phase 3): the page asks for every issue's id in the listing's order (`GET /series/:id/book-ids`, ids and their libraries only, null past 20,000 issues) and opens the editor on the first issue of the month in view. Past 20,000 it steps through the month in view, as before. A magazine's page is unchanged: it still lists the whole run under year headings, and never gets `issueMonths`.
- Sorting by title or date added sorts inside the month in view.

The collapsed card and the Series browse card are shared with magazines and already rank in SQL and keep four and nine covers.

### N2.3 Several files for one day

Editions (morning, evening, a regional one) and sections or supplements (Sport, a weekend magazine) give several files one date. Today they would all read "8 November 2025", share one sort key and sit in the order they were added.

Built in the second phase, for newspaper libraries only. A magazine's name is read as before and never gets an edition.

- **Stored** as a new column, `magazine_metadata.issue_edition` (`varchar(60)`, null, migration `0189_add_magazine_issue_edition`): the words after the date in a newspaper's file name as they are written, less the paper's own name (`Sport`, `Evening Edition`, `Late Edition`, `Scotland`, `Christmas Special`). More than ten words after the date are a headline, not an edition, and are not kept. It has to be a fact of its own and not part of the label, because a rename builds the file name from the facts: a label alone would be lost, and two files of one day would be renamed onto each other.
- **Kind** says what the file is, with the kinds there are. It is `supplement` when the edition has a word from a fixed list (`NEWSPAPER_SUPPLEMENT_WORDS`): in English sport, sports, business, money, finance, review, travel, culture, arts, magazine, puzzles, property, motoring, supplement, section and pullout, and since phase 3 the common section words of French, German, Spanish, Italian and Dutch (economie, cahier, Wirtschaft, Beilage, deportes, suplemento, cultura, bijlage and their like), compared without case or accents. Otherwise it is what the magazine rules read from the name (`special` for a "Christmas Special"), which leaves `regular` for any other edition of the paper.
- **Learned from a hand edit** (phase 3). No list knows every section. When a person sets the kind of a file by hand, the title's other files whose names give the same edition (compared without case, accents or punctuation) take that kind, at once and when files are added later, whatever the word list says. Only their stored kind changes: they stay issues read from their names. Resetting the hand edit takes back what the title learned from it.
- **The library's own names.** A newspaper library can hold a list of section names that are supplements in every title of it ("Supplement names" in the library editor). A file whose edition has one of them is a supplement as if the fixed list had it, compared the same way; a name of several words has to stand there whole. A kind a person set by hand for that edition still counts for more.
- **Ordered** by day, then inside the day: the paper with no edition name, then named editions A to Z, then supplements A to Z. The series index has no room for this (its fraction is four digits by rule, D3), so it is a tie-break after the index, read from the stored kind and edition, wherever issues are put in series order: the title's listing and the covers on its card, and since phase 3 the "More Issues" shelf, the next issue a reader moves on to, OPDS feeds, and a library sorted by series index or collapsed by title. An issue with no edition is not moved by it, and only rows of a newspaper library look their issue up, so books and magazines keep the order and the cost they had.
- **Labelled** "8 November 2025 · Sport". `{issue}` gives `2025-11-08 Sport`. The kind word joins the file name only when neither the edition nor the library's own names say it already (`2025-11-08 Racing Supplement`, and `2025-11-08 Christmas Special` once, not twice). A move to another library goes by the names of that library. A file named this way reads back to the same day, kind and edition.
- **Shown** as one card each (the user's choice, N3), beside the paper of its day. Under year headings a magazine's specials sit in a row of their own, "Specials and extras"; an issue with an edition stays in the run instead, so a day's supplement is not parted from its paper.

A file named by its day below a month folder may carry its edition too (`2025/11/08 Sport.pdf`, `2025/1108 Sport.pdf`). A person can set or clear the edition in the issue editor, which offers the field for newspaper issues only: letters, digits, spaces and `& ' . , + -`, with at least one letter, up to 60 characters. The server refuses an edition for an issue outside a newspaper library (400).

### N2.4 Possible gaps

The magazine rules read a rhythm and name what breaks it. Run over a Monday to Saturday daily of 2025 they name 53 missing issues: every Sunday, and Christmas Day. A daily needs its own rule.

Built in the second phase, for a newspaper whose issues come out more often than weekly (a weekly or monthly paper, a paper ordered by number and a title of fewer than four dated issues keep the magazine rules): the weekdays a title appears on are read from its own issues on both sides of each hole, before any day is named missing. The switch reads "Possible gaps" as for a magazine, with its own hint and its own caution under the count.

- A hole is a run of days with no issue between two days that have one. On each side of it, a weekday counts as a publishing day when the title has an issue on at least half of that weekday's dates in the six weeks next to the hole. A side can say so only where those six weeks, cut to the title's own run, hold at least three dates of that weekday. Where both sides can say, both must agree, so a paper that added a Sunday edition shows no missing Sundays before the change; where only one side can say, that side decides; where neither can, the day is not named.
- A missing day is named only on a publishing weekday. A Monday to Saturday paper has no missing Sundays.
- A day the paper skips every year (25 December, 1 January) is its habit, not a gap (phase 3). A calendar date is not named when it is missing from a short hole (three publishing days at most) in at least two years of the run, and the title has no issue on that date in any year. A run that has passed the date only once cannot tell it from a lost issue and names it, as a lead to check. A holiday that moves with Easter (Maundy Thursday to Easter Monday, Ascension Day, Whitsun, Corpus Christi) is known by its distance from Easter Sunday in the same way, so a paper that never appears on Good Friday has no gap there. A holiday set by a weekday of a month is still named, and a long hole is never read as a habit.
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
5. How six-digit names that stay open get their day: a question on the title's page, or a library setting. **Answered: the title's page asks, and no setting is added.**
6. How sections outside the word list become supplements: more words, or learning from hand edits. **Answered: both, learning from the kind a person sets.**
7. What to do with a day every paper skips. **Answered: learn it from the paper's own years.**

## Phases

**Phase 1.** The `newspapers` content type (schema, migration, DTOs, the library editor and the New library preview); `isPeriodicalLibrary` in place of the shared comparisons; the newspaper reading defaults (N2.1); the month-at-a-time page (N2.2); the new library defaults (N2.6); wording; unit tests and an end-to-end scenario over a real scan; a scale check with a year or more of daily issues.

**Phase 2 (built).** Editions and supplements (N2.3). Possible gaps by publishing weekday (N2.4). Six-digit dates settled from a title's other names (N2.1, item 5).

**Phase 3 (built).** What phase 2 left open: one listing query on a paper's first open, "Edit metadata" for the whole title, the order inside a day everywhere issues are in series order, supplement words in five more languages and kinds learned from hand edits, days skipped every year, the question about six-digit names, and scan arrivals folded into their title's card. Three choices were the user's (N3, items 5 to 7).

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

**After phase 3** the probe ran once more over the same 11,000 issues, with three requests added. Median of seven:

| Request                                                          | Median | Before        |
| ---------------------------------------------------------------- | ------ | ------------- |
| Open the page: the latest month's issues and the count per month | 62 ms  | 110 to 129 ms |
| Jump to a month (June 2010)                                      | 68 ms  | 77 to 107 ms  |
| A later page inside a month                                      | 49 ms  | 89 ms         |
| The same title listed whole: first page and year runs            | 182 ms | 221 to 240 ms |
| The same title listed whole: page 100 of 220                     | 104 ms | 114 to 129 ms |
| Possible gaps                                                    | 75 ms  | 70 to 117 ms  |
| The Series browse list, first page                               | 191 ms | 190 ms        |
| Every issue's id, for "Edit metadata" (11,000 ids, 110 kB)       | 95 ms  | new           |
| The next issue after 15 June 2010                                | 19 ms  | new           |
| Six-digit names left open (there are none)                       | 10 ms  | new           |

The open is about half what it was: the listing runs once, and a newspaper's detail no longer reads its 11,000 member rows, which also lowers the floor of every later page (49 ms). The whole listing with its year runs is back under what it cost before the order inside a day was added (197 ms), since that order is now one guarded lookup per row and not two.

In the running app, with the dev library grown to 643 files (two "Gardening" files for 6 and 8 November, and a third paper of four files named `Ledger_210101.pdf` to `Ledger_210401.pdf`): scanned with the library page open, the new paper arrived as one card that counted up (seen at 3 issues mid-scan, then 4), no card of a single issue appeared, and the daily's card read 588 when the scan ended. The new paper's page asked which day `Ledger_210101.pdf` is; choosing 1 January 2021 dated all four files and removed the question, and taking the edit back brought the question back for all four. Setting the kind of the 6 November "Gardening" to supplement by hand made the 8 November one a supplement, and the day then listed as the paper, Evening Edition, Business, Gardening, Sport, on the title's page, on the "More Issues" shelf and in the next issue lookups. "Edit metadata" from November 2025 opened the editor at 1 of 588.

After the review fixes (2026-12-15), with a 644th file added, `Courier_251109 Gardening.pdf`: the daily's page asked which day it is, and choosing 9 November 2025 saved it as a supplement and left the 8 November "Gardening" a supplement. On the committed phase 3 code the same answer saved it as an edition and turned the 8 November one back. While a reset or an answer was being followed, `open-days` said `continuing` (6 of about 20 requests made during each of three edits), and not once it was done. Re-reading the library changed none of its 644 files (2.1 s).

After the four minor fixes (same day): the editor's Folders step for the dev library showed `Morning Ledger/Ledger_210101.pdf` as 1 January 2021, the day its hand edit gave it, and the same request without the library's id left it undated. The pages of a newspaper (589 files), a book series and a magazine answered with the counts they had. With arrivals simulated in the page (every card loaded), two files of the daily took its card from 589 to 591 and a new title got one card counting 2. The dev library has four titles, so a page with cards still to load was not seen in the app: that case rests on the unit tests.

After the open items (same day), with six files added (`Post_251108.pdf`, `Post_251110.pdf` and `Post_251110 Harbourside.pdf` for the Evening Post, and a new paper of three files): scanned with the library page open, the Evening Post card moved to the front with its new covers 1.6 seconds after its count went from 6 to 9, and the new paper's card took each new cover as it came. Saving "harbourside" as a supplement name made both papers' "Harbourside" files supplements (2 changed, 0.4 s). Answering the question about `Courier_251109 Gardening.pdf` and taking the answer back left the file under its own name, with no position and no published date, and the header on the 8 November paper. Accepting a date for the undated issue moved the header to it at once. That reading was put into the dev database by hand, since reading a cover is a paid request. Possible gaps named 15 October 2025, the one weekday the run lacks. The rule for Good Friday rests on unit tests, as the test papers appear on that day.

## Built so far

Phase 1:

- The content type, migration `0188_add_newspaper_libraries`, the shared helpers, the reading defaults and the new library defaults, as designed above.
- Month paging: a newspaper's page lists by month only when its run has more than 120 issues (`NEWSPAPER_MONTH_PAGING_MIN_ISSUES`). A shorter run lists whole under year headings, as a magazine does.
- Tests: unit tests beside the code, and `server/test/newspaper-library.e2e-spec.ts` over a real scan.

Phase 2:

- Editions and supplements: migration `0189_add_magazine_issue_edition`, the reading of the words after the date, the kind, the label, the file name, the order inside a day and the editor field, as N2.3 says.
- Possible gaps for a newspaper (`possibleNewspaperIssueGaps`), in place of phase 1's hidden switch and null answer, as N2.4 says.
- Six-digit names (`sixDigitNameOf`, `settleSixDigitOrder`), as N2.1 item 5 says.
- Tests: `newspaper-issue-editions.test.ts`, `newspaper-six-digit-days.test.ts` and `newspaper-issue-gaps.test.ts` beside the code, three more scenarios in the end-to-end file, and client specs for the editor field, the gap panel's wording and the year sections.

Phase 3:

- A paper's first open: whether the series holds newspaper issues is asked first (one indexed lookup), so the page reads its months and lists once, where it listed twice. A newspaper's detail no longer reads a row per member: its issues count a file each, which is what the member rows gave (a date index is never a whole volume number).
- "Edit metadata" for the whole title: `GET /series/:id/book-ids` and `seriesEditTarget` on the page.
- The order inside a day in every series-ordered query (`sameDayIssueOrderBy`, a guarded lookup only newspaper rows pay), and in the next issue lookup, which now walks a day's files in order and no longer passes over them.
- Hand edits teach a title (`HandEditedIssue`, read once per name reader through `MagazineMetadataRepository.findHandEdited`): the kind of an edition, and where the year sits in six-digit days. After a hand edit or its reset the title's files are read again (`ScannerService.followHandEditedIssue`), for ten seconds at most in the request and in the background past that, which the page then says.
- After a review of phase 3 (four fixes, and one found while making them):
  - An answer about six-digit names is saved with the kind the title already learned for the file's edition (`ScannerService.newspaperNamingProof`). As the title's newest hand edit it used to teach the edition the word list's kind again.
  - A library's follow passes run one at a time, in the order asked for, and each reads the hand edits when its turn comes (`HandEditFollows`). Two at once could leave a title split between two readings.
  - `GET /magazine-issues/open-days` also says `continuing` while a pass for the title waits or runs. The page then shows that the files are being read again, asks nothing, looks again every three seconds, and reloads its listing when the pass is done. It used to ask the same question again about a file the pass had not reached.
  - A library's hand edits are filed by folder once and kept for 30 seconds (`handEditsByScope`, up to 16 libraries), so the file events of a burst share one read. A hand edit, or its reset, drops what is kept.
  - The name reader lists a title's folder only for a name its other names settle, as before phase 3. A wrong comparison had it list the folder for every file, in magazine libraries too, with the same results at the cost of a listing per file event.
- The review's four minor findings, fixed after that:
  - A title's learned kinds are looked up among its own entries only (`learnedKindOf`). An edition named "Constructor" found what every object carries under that name, and its file could not be stored.
  - A series' member rows are left unread only when every listed book is a newspaper's (`onlyNewspaper` in `SeriesRepository.findDetail`). A series a newspaper shares with books of another library counts their volumes, chapters and chapter gaps again.
  - The preview of a library that exists reads names with the reader its scans use: `POST /libraries/magazine-issues/preview` takes a `libraryId`, which the Folders step of the editor sends. "How issues will read" then shows what the library's hand edits teach, where it used to leave such a name undated.
  - On a library page collapsed by title that still has cards to load (it loads 100 at a time), a scan makes no card for a title the page does not show (`allShown` in `foldScanBooks`). The title's own card may be among those to load, and a card made from the arrivals stood beside it counting them alone. Its book still counts for the header.
- The question about open six-digit names: `GET /magazine-issues/open-days`, `POST /books/:id/magazine-issue/day-order` (needs the edit metadata permission), and `OpenIssueDaysPanel` on a newspaper's page.
- Days skipped every year (`datesSkippedEveryYear`), as N2.4 says.
- Scan arrivals on a library page collapsed by title: a book of a title joins that title's card, which counts one more, and the first book of a new title becomes its one card (`foldScanBooks`). The scan's cards now carry their series id. A flat page is unchanged. This is shared with magazines and books in series, which had the same stream of single cards.
- Tests: `newspaper-hand-edits.test.ts`, more cases in `newspaper-issue-gaps.test.ts`, `magazine-issue.service.test.ts` and `series.service.newspaper.test.ts`, three more scenarios and a longer one in the end-to-end file, and client specs for the panel, its composable, the edit target and the folding.

After phase 3, the open items:

- Possible gaps reads the regular issues of the run only (`findIssueFacts`). A supplement or a special neither fills a gap nor makes one, so a daily with a section a day has half its rows read. The bound of 20,000 now counts regular issues, for magazines too: a title past it only with its specials gets an answer where it got none.
- A file that loses its day, number or volume loses what they gave it, for magazines too (the user's choice). When a hand edit is taken back, or a re-read gives less than the file held, the title, the series index and the published date and year go back to what the file says without them (`takeBackLostIssueFields` in `MetadataService`). Only a value that is still the one the lost issue gave is touched: one typed by hand, or locked, stays. The title counts as given under the name in the path and under the series' own name, before and after the re-read. A file that cannot be opened at that moment gets its file name as title and no place or date, since no later read would know what to take back. A row that lost its day before this change is not looked for. It is put right when the file is dated again and that answer is taken back.
- Good Friday, Easter Monday and the other days that hang on Easter are a habit like 25 December, as N2.4 says.
- A newspaper library has its own list of supplement names (the user's choice): `libraries.newspaper_section_words`, migration `0190_add_newspaper_section_words`, "Supplement names" under Scanning in the library editor, up to 100 names of 60 characters. Saving a changed list reads the kinds of the library's editions again in the background (`ScannerService.followSectionWords`), 200 files at a time, and changes nothing but the kind. A scan reads the list once when it starts, so a list saved while one runs is followed at once and once more when the scan is done. The preview in the Folders step reads with the list as it stands in the form.
- A title learns from every hand edit of its library. The latest 5,000 used to count, so accepting many dates from covers could push a title's lesson out. Edits of one file-name pattern, edition and kind teach the same, so the database gives the latest of each (`findHandEdited`), and with them the latest 200 six-digit names of each top folder.
- A library page collapsed by title reads the rows on screen again while a scan adds to it, 1.5 seconds after an arrival and at most every 5 seconds, less often where the listing is slow (`useSettledScanCards`, `refreshRange` in `useBookWindow`). Covers, place and count are then the server's, and a title the scan adds shows at its place however many titles the library has. The rows stay on screen until the new ones are read. Rows the page loads meanwhile are read with them, and what was changed on a card meanwhile stays. A read that fails is tried again up to five times, after 5 seconds and then twice as long each time. It does the same when the library's count changes as a scan, upload or transfer ends: the doc said here that the page loads again at the end of a scan, but only its header and its jump rail did. A flat page is unchanged.
- Accepting a date in the "Dates from covers" panel reads the header's latest issue again, for magazines too, and leaves an opened description open.
- Tests: new cases beside the code for each, four scenarios in the end-to-end file, and `live-scan-page.test.ts`, which runs a page of 250 titles through a scan.

## Still open

- Possible gaps reads one row per regular issue each time the switch is on (70 to 117 ms at 11,000, not measured again). The answer needs every date, and a kept answer would have to follow every edit, scan and access rule, so none is kept.
- A holiday set by a weekday of a month (Thanksgiving, a bank holiday Monday) is still named as a possible gap: a title missing many issues of one weekday would look the same. So are days that hang on the Orthodox Easter.
- A title is the files that share a folder scope, as for the name proof. Files of one title kept in folders apart do not teach each other. That is by design: the folder is what tells two titles with alike file names apart.
- While a scan runs, a count on a card can be a few out for the seconds until the page next reads its rows.
