import type { ReadStatus } from "./book";

/** Suggestions returned by `GET /discovery`, best match first. */
export const DISCOVERY_SUGGESTION_LIMIT = 60;

/** Finished books that shape one reader's suggestions, most telling first. */
export const DISCOVERY_SEED_LIMIT = 50;

/** A finished book that led to a suggestion. */
export type DiscoverySeedRef = {
  title: string;
  /** Null when the read is known only from Hardcover, or its book has left the library. */
  bookId: number | null;
};

export type DiscoveryLibraryBook = {
  id: number;
  readStatus: ReadStatus | null;
};

/** A book other readers of the viewer's finished books also enjoyed. */
export type DiscoverySuggestion = {
  /** The Goodreads work id: one suggestion per work, whatever the edition. */
  workId: string;
  goodreadsBookId: string;
  title: string;
  author: string | null;
  coverUrl: string | null;
  /** Goodreads average rating, 0 to 5. */
  rating: number | null;
  ratingsCount: number | null;
  pageCount: number | null;
  /** Plain text, shortened. */
  description: string | null;
  /** The finished books whose readers enjoyed this one, strongest first, three at most. */
  becauseOf: DiscoverySeedRef[];
  /** How many finished books point at this one, `becauseOf` included. */
  becauseOfCount: number;
  /** The copy in a library the viewer can open, when there is one. */
  libraryBook: DiscoveryLibraryBook | null;
  onHardcoverWantToRead: boolean;
};

export const DISCOVERY_RUN_PHASES = ["shelves", "lookups", "lists"] as const;
export type DiscoveryRunPhase = (typeof DISCOVERY_RUN_PHASES)[number];

/**
 * How the last refresh ended. `blocked` is a bot check on Goodreads: nothing more can be read until
 * it clears, and what was read before it is kept.
 */
export const DISCOVERY_RUN_OUTCOMES = ["ok", "blocked", "failed"] as const;
export type DiscoveryRunOutcome = (typeof DISCOVERY_RUN_OUTCOMES)[number];

export type DiscoveryRunStatus = {
  running: boolean;
  phase: DiscoveryRunPhase | null;
  done: number;
  total: number;
};

export type DiscoveryHardcoverState = "connected" | "not_connected";

export type DiscoveryOverview = {
  suggestions: DiscoverySuggestion[];
  seeds: {
    /** Finished books that could shape suggestions. */
    total: number;
    /** Those whose reader lists have been read and are counted in `suggestions`. */
    used: number;
    /** Those a refresh would still look up. */
    pending: number;
    /** Those Goodreads has no match for. */
    unmatched: number;
  };
  lastRefreshedAt: string | null;
  lastOutcome: DiscoveryRunOutcome | null;
  run: DiscoveryRunStatus;
  /** False when the server's Goodreads metadata provider is turned off, which also stops refreshes. */
  goodreadsEnabled: boolean;
  hardcover: DiscoveryHardcoverState;
  dismissedCount: number;
};

export type DismissDiscoverySuggestionPayload = {
  workId: string;
  title: string;
};
