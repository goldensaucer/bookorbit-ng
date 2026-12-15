import { readdir } from 'fs/promises';
import { join } from 'path';

import {
  foldWord,
  magazineIssueEditionKey,
  newspaperSectionKeys,
  settleIssueShapes,
  type IssueNameReading,
  type IssueNaming,
  type MagazineIssue,
  type MagazineIssueKind,
  type MagazineIssueParse,
  type PeriodicalKind,
} from '@bookorbit/types';

import { isPrimaryFormat } from '../../scanner/lib/classify';
import {
  isIssueGroupingFolder,
  parseMagazinePath,
  provenNamingFor,
  readUnsettledIssueName,
  sixDigitNameOf,
  type IssueNamingProof,
  type SixDigitName,
  type SixDigitOrder,
} from './magazine-issue-parser';

/** Directory entries read for one magazine's names. Past it the proof rests on the names read so far. */
export const MAGAZINE_NAMING_ENTRY_BUDGET = 20_000;

/** What a magazine's file names prove about its names that read two ways. */
export interface ProvenMagazineNaming {
  naming: IssueNamingProof;
  /** The magazine's files whose reading follows the proof, as paths below the library folder with `/`. */
  decided: readonly string[];
}

const NOTHING_PROVEN: ProvenMagazineNaming = { naming: {}, decided: [] };

/**
 * An issue of a newspaper someone set by hand, with its file's path below the library folder. The
 * title's other files learn from it: its date says where the year sits in the title's six-digit days,
 * and its kind is the kind of every file named by the same edition.
 */
export interface HandEditedIssue {
  relativePath: string;
  issueDate: string | null;
  kind: MagazineIssueKind;
}

interface ScopeHandEdits {
  edits: readonly HandEditedIssue[];
  /** One of them has a name the folder's other names settle, so what it teaches needs the folder listed. */
  settledByNames: boolean;
}

/** A newspaper library's hand-edited issues, by the folder whose names settle their titles. */
export type HandEditsByScope = ReadonlyMap<string, ScopeHandEdits>;

/** Gives a newspaper library's hand-edited issues, as `handEditsByScope` files them. */
export type HandEditLoader = () => Promise<HandEditsByScope>;

interface TwoWayName {
  path: string;
  reading: IssueNameReading;
}

interface SixDigitPath {
  path: string;
  days: SixDigitName;
}

function magazineKey(reading: IssueNameReading): string {
  return foldWord(reading.seriesName ?? '');
}

const SIX_DIGIT_ORDERS: readonly SixDigitOrder[] = ['year-first', 'year-last'];
/** Days needed before their rhythm says anything, and the longest gap a paper's usual rhythm has. */
const RUN_MIN_DAYS = 4;
const RUN_MAX_USUAL_GAP = 31;
const RUN_STEADY_SHARE = 0.75;
const MS_PER_DAY = 86_400_000;

/**
 * Whether days read as a paper's run: at least four of them, usually no more than a month apart, with
 * three gaps in four close to the usual one. Consecutive days do, and so does the first of every month;
 * the 25th of November year after year does not, and neither do a few days in a row once a month.
 */
function readsAsRun(isoDays: readonly string[]): boolean {
  const days = [...new Set(isoDays)].map((day) => Date.parse(day) / MS_PER_DAY).sort((a, b) => a - b);
  if (days.length < RUN_MIN_DAYS) return false;
  const gaps = days.slice(1).map((day, index) => day - days[index]!);
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!;
  if (usual > RUN_MAX_USUAL_GAP) return false;
  const steady = gaps.filter((gap) => gap <= usual * 2 && gap * 2 >= usual).length;
  return steady >= gaps.length * RUN_STEADY_SHARE;
}

/**
 * Where the year sits in a title's six-digit days. A name only one order fits proves it for them all,
 * unless another name proves the opposite. Failing that, the order someone `picked` by dating one such
 * file by hand stands. Where every name fits both, the order stands under which the days read as a
 * paper's run and the other order's do not. Undefined when the names leave it open.
 */
export function settleSixDigitOrder(names: readonly SixDigitName[], picked?: SixDigitOrder): SixDigitOrder | undefined {
  const proves = (order: SixDigitOrder, other: SixDigitOrder) => names.some((name) => name[order] !== null && name[other] === null);
  const [first, last] = [proves('year-first', 'year-last'), proves('year-last', 'year-first')];
  if (first !== last) return first ? 'year-first' : 'year-last';
  if (picked) return picked;
  if (first) return undefined;
  const open = names.filter((name) => name['year-first'] !== null && name['year-last'] !== null);
  const runs = SIX_DIGIT_ORDERS.filter((order) => readsAsRun(open.map((name) => name[order]!)));
  return runs.length === 1 ? runs[0] : undefined;
}

/** The order a hand-set date gives a title's six-digit days: the one that reads the edited file's name as that date. */
function pickedSixDigitOrder(edits: readonly HandEditedIssue[]): SixDigitOrder | undefined {
  let picked: SixDigitOrder | undefined;
  for (const { relativePath, issueDate } of edits) {
    const days = issueDate ? sixDigitNameOf(relativePath) : null;
    if (!days || days['year-first'] === days['year-last']) continue;
    picked = SIX_DIGIT_ORDERS.find((order) => days[order] === issueDate) ?? picked;
  }
  return picked;
}

/** The kind each hand-edited file gives the edition its path names, under what the title's names prove. */
function learnedEditionKinds(edits: readonly HandEditedIssue[], naming: IssueNamingProof): Record<string, MagazineIssueKind> | null {
  const kinds: Record<string, MagazineIssueKind> = {};
  for (const { relativePath, kind } of edits) {
    const edition = parseMagazinePath(relativePath, naming, 'newspaper').issueEdition;
    if (edition) kinds[magazineIssueEditionKey(edition)] = kind;
  }
  return Object.keys(kinds).length > 0 ? kinds : null;
}

/** Whether a name is one a title's other names settle: one that reads two ways, or a newspaper's six-digit day. */
function isSettledByNames(path: string, kind: PeriodicalKind): boolean {
  return readUnsettledIssueName(path, kind).twoWay !== null || (kind === 'newspaper' && sixDigitNameOf(path) !== null);
}

class NamingEvidence {
  private readonly magazines = new Map<string, TwoWayName[]>();
  private readonly sixDigitNames = new Map<string, SixDigitPath[]>();
  private readonly handEdits = new Map<string, HandEditedIssue[]>();

  constructor(private readonly kind: PeriodicalKind) {}

  /** Only a newspaper's hand edits teach its title anything. */
  addHandEdit(edit: HandEditedIssue): void {
    if (this.kind !== 'newspaper') return;
    const relativePath = edit.relativePath.replace(/\\/g, '/');
    addTo(this.handEdits, magazineKey(readUnsettledIssueName(relativePath, this.kind)), { ...edit, relativePath });
  }

  add(relativePath: string): void {
    const path = relativePath.replace(/\\/g, '/');
    const reading = readUnsettledIssueName(path, this.kind);
    const days = this.kind === 'newspaper' ? sixDigitNameOf(path) : null;
    if (days) {
      // Read again once the title's order is known: only then can it say which of day and month comes first.
      addTo(this.sixDigitNames, magazineKey(reading), { path, days });
    } else if (reading.twoWay) {
      addTo(this.magazines, magazineKey(reading), { path, reading });
    }
  }

  proven(): Map<string, ProvenMagazineNaming> {
    const proven = new Map<string, ProvenMagazineNaming>();
    for (const key of new Set([...this.magazines.keys(), ...this.sixDigitNames.keys(), ...this.handEdits.keys()])) {
      const edits = this.handEdits.get(key) ?? [];
      const sixDigitNames = this.sixDigitNames.get(key) ?? [];
      const sixDigits = settleSixDigitOrder(
        sixDigitNames.map(({ days }) => days),
        pickedSixDigitOrder(edits),
      );
      const spelled = sixDigitNames.flatMap(({ path }) => {
        const reading = readUnsettledIssueName(path, this.kind, sixDigits);
        return reading.twoWay ? [{ path, reading }] : [];
      });
      const names = [...(this.magazines.get(key) ?? []), ...spelled];

      const settled: IssueNaming = {};
      for (const { shape, answer, by } of settleIssueShapes(names.map(({ reading }) => reading))) {
        if (by === 'names' && answer !== null) settled[shape] = answer;
      }
      const shapes: IssueNamingProof = { ...provenNamingFor(this.kind, settled), ...(sixDigits ? { sixDigits } : {}) };
      const editionKinds = learnedEditionKinds(edits, shapes);
      const naming: IssueNamingProof = { ...shapes, ...(editionKinds ? { editionKinds } : {}) };
      // A name only one reading fits reads the same with or without the proof.
      const decided = names.filter(({ reading }) => {
        const twoWay = reading.twoWay!;
        return naming[twoWay.shape] !== undefined && Object.keys(twoWay.readings).length > 1;
      });
      const ordered = sixDigits ? sixDigitNames.filter(({ days }) => days['year-first'] !== null && days['year-last'] !== null) : [];
      const follows = [...new Set([...decided, ...ordered].map(({ path }) => path))];
      if (follows.length > 0 || editionKinds) proven.set(key, { naming, decided: follows });
    }
    return proven;
  }
}

function addTo<T>(byKey: Map<string, T[]>, key: string, value: T): void {
  const values = byKey.get(key);
  if (values) values.push(value);
  else byKey.set(key, [value]);
}

/** The key `proveMagazineNaming` files a path's magazine under. */
export function magazineNamingKey(relativePath: string): string {
  return magazineKey(readUnsettledIssueName(relativePath));
}

/**
 * Settles names that read two ways from the other names of the same magazine: "2024-03" is issue 3,
 * not March, once the magazine also has a "2024-13", and "03-05-2024" is 5 March beside a
 * "03-25-2024". A newspaper's six-digit days are settled the same way (see `settleSixDigitOrder`). Only
 * what the names prove is kept: a shape they leave open reads the way the parser reads a name on its
 * own. Keyed by magazine as `magazineNamingKey` gives it.
 */
export function proveMagazineNaming(relativePaths: Iterable<string>, kind: PeriodicalKind = 'magazine'): Map<string, ProvenMagazineNaming> {
  const evidence = new NamingEvidence(kind);
  for (const relativePath of relativePaths) evidence.add(relativePath);
  return evidence.proven();
}

/**
 * Whether an issue stored from a file differs from what its path reads now. An issue dated from inside
 * its archive keeps that date while the path gives none finer than a year, so only its numbers count.
 * The kind counts for a file that names an edition, whose kind its title can learn.
 */
export function issueReadsDifferently(stored: MagazineIssue, read: MagazineIssueParse): boolean {
  const numbersDiffer =
    stored.issueNumber !== read.issueNumber ||
    stored.issueVolume !== read.issueVolume ||
    (stored.issueNumberEnd ?? null) !== (read.issueNumberEnd ?? null);
  if (numbersDiffer || (stored.issueEdition ?? null) !== (read.issueEdition ?? null)) return true;
  if (read.issueEdition && stored.kind !== read.kind) return true;
  const datedInside = stored.source === 'embedded' && (read.precision === null || read.precision === 'year');
  if (datedInside) return false;
  return stored.issueDate !== read.issueDate || stored.precision !== read.precision || (stored.issueEndDate ?? null) !== (read.issueEndDate ?? null);
}

/** The library folder a file sits in, from its path below that folder. Null when the two do not fit. */
export function libraryFolderOf(absolutePath: string, relativePath: string): string | null {
  const relative = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!relative || !absolutePath.replace(/\\/g, '/').endsWith(`/${relative}`)) return null;
  return absolutePath.slice(0, absolutePath.length - relative.length - 1);
}

interface NamingScope {
  folder: string;
  /** Every folder below is the magazine's, or only those that sort issues by year or kind. */
  deep: boolean;
}

function scopeOf(path: string): NamingScope {
  const [top, ...rest] = path.split('/').filter(Boolean);
  // Loose files, and a library folder that is itself one magazine sorted by year, share the top of the library.
  return rest.length === 0 || isIssueGroupingFolder(top!) ? { folder: '', deep: false } : { folder: top!, deep: true };
}

async function provenBelow(
  libraryFolder: string,
  scope: NamingScope,
  maxEntries: number,
  kind: PeriodicalKind,
  handEdits: readonly HandEditedIssue[],
): Promise<Map<string, ProvenMagazineNaming>> {
  const evidence = new NamingEvidence(kind);
  for (const edit of handEdits) evidence.addHandEdit(edit);
  let budget = maxEntries;

  async function walk(relative: string): Promise<void> {
    if (budget <= 0) return;
    // A folder that cannot be listed proves nothing; the scan itself reports unreadable folders.
    const listed = await readdir(join(libraryFolder, relative), { withFileTypes: true }).catch(() => []);
    const entries = listed
      .filter((entry) => !entry.name.startsWith('.'))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .slice(0, budget);
    budget -= entries.length;
    for (const entry of entries) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (scope.deep || isIssueGroupingFolder(entry.name)) await walk(path);
      } else if (isPrimaryFormat(entry.name)) {
        evidence.add(path);
      }
    }
  }

  await walk(scope.folder);
  return evidence.proven();
}

/** Gives a newspaper library's own words for the sections that are supplements. */
export type SectionWordLoader = () => Promise<readonly string[]>;

/** What a title's names prove, with what the library's own section words say of its files. */
function withSectionKeys(proven: ProvenMagazineNaming, sectionKeys: readonly string[]): ProvenMagazineNaming {
  return sectionKeys.length === 0 ? proven : { ...proven, naming: { ...proven.naming, sectionKeys } };
}

const NO_HAND_EDITS: ScopeHandEdits = { edits: [], settledByNames: false };

/**
 * Files a newspaper library's hand-edited issues, given the oldest edit first so the latest says what
 * holds, by the folder whose names settle their titles. Done once for a library's readers to share.
 */
export function handEditsByScope(edits: readonly HandEditedIssue[]): HandEditsByScope {
  const byScope = new Map<string, { edits: HandEditedIssue[]; settledByNames: boolean }>();
  for (const edit of edits) {
    const relativePath = edit.relativePath.replace(/\\/g, '/');
    const folder = scopeOf(relativePath).folder;
    let held = byScope.get(folder);
    if (!held) {
      held = { edits: [], settledByNames: false };
      byScope.set(folder, held);
    }
    held.edits.push({ ...edit, relativePath });
    held.settledByNames ||= isSettledByNames(relativePath, 'newspaper');
  }
  return byScope;
}

/**
 * Reads what magazines' names prove, listing each magazine's folder once for as long as the reader is
 * kept. A scan keeps one for its run, so every file of a magazine is read under the same proof. Only
 * a name that reads two ways, or a newspaper's six-digit day, lists anything, and most magazines have
 * none. `kind` is the library's: a newspaper's names settle less (see `provenNamingFor`), and the parser
 * reads its paths by the same kind. `loadHandEdits` gives a newspaper library's hand-edited issues, read
 * once, which its titles learn from (see `HandEditedIssue`); they alone list no folder. `loadSectionWords`
 * gives the library's own words for its sections, read once as well.
 */
export class MagazineNamingReader {
  private readonly listings = new Map<string, Promise<Map<string, ProvenMagazineNaming>>>();
  private handEdits: Promise<HandEditsByScope> | null = null;
  private unproven: Promise<ProvenMagazineNaming> | null = null;

  constructor(
    private readonly maxEntries = MAGAZINE_NAMING_ENTRY_BUDGET,
    readonly kind: PeriodicalKind = 'magazine',
    private readonly loadHandEdits?: HandEditLoader,
    private readonly loadSectionWords?: SectionWordLoader,
  ) {}

  /** A reader like this one that goes by these section words instead of the library's, for a list not saved yet. */
  withSectionWords(words: readonly string[]): MagazineNamingReader {
    return new MagazineNamingReader(this.maxEntries, this.kind, this.loadHandEdits, () => Promise.resolve(words));
  }

  async read(libraryFolder: string, relativePath: string): Promise<ProvenMagazineNaming> {
    const path = relativePath.replace(/\\/g, '/');
    const scope = scopeOf(path);
    const [handEdits, unproven] = await Promise.all([this.handEditsIn(scope), this.readUnproven()]);
    const listsFolder = handEdits.settledByNames || isSettledByNames(path, this.kind);
    if (!listsFolder && handEdits.edits.length === 0) return unproven;
    const key = `${libraryFolder}\n${scope.folder}\n${listsFolder}`;
    let listing = this.listings.get(key);
    if (!listing) {
      const { sectionKeys = [] } = unproven.naming;
      listing = (
        listsFolder
          ? provenBelow(libraryFolder, scope, this.maxEntries, this.kind, handEdits.edits)
          : Promise.resolve(provenFromHandEdits(handEdits.edits, this.kind))
      ).then((titles) => new Map([...titles].map(([title, proven]) => [title, withSectionKeys(proven, sectionKeys)])));
      this.listings.set(key, listing);
    }
    return (await listing).get(magazineKey(readUnsettledIssueName(path, this.kind))) ?? unproven;
  }

  /** What holds for a title whose names prove nothing: the library's section words, if it has any. */
  private readUnproven(): Promise<ProvenMagazineNaming> {
    this.unproven ??=
      this.kind === 'newspaper' && this.loadSectionWords
        ? this.loadSectionWords().then((words) => withSectionKeys(NOTHING_PROVEN, newspaperSectionKeys(words)))
        : Promise.resolve(NOTHING_PROVEN);
    return this.unproven;
  }

  private async handEditsIn(scope: NamingScope): Promise<ScopeHandEdits> {
    if (this.kind !== 'newspaper' || !this.loadHandEdits) return NO_HAND_EDITS;
    this.handEdits ??= this.loadHandEdits();
    return (await this.handEdits).get(scope.folder) ?? NO_HAND_EDITS;
  }
}

function provenFromHandEdits(edits: readonly HandEditedIssue[], kind: PeriodicalKind): Map<string, ProvenMagazineNaming> {
  const evidence = new NamingEvidence(kind);
  for (const edit of edits) evidence.addHandEdit(edit);
  return evidence.proven();
}
