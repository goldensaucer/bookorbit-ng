import { sql } from 'drizzle-orm';
import { check, date, index, integer, jsonb, pgTable, primaryKey, real, timestamp, varchar } from 'drizzle-orm/pg-core';
import type { DiscoveryRunOutcome } from '@bookorbit/types';

import { users } from './auth';

/** One entry of a Goodreads "readers also enjoyed" list, as stored. */
export interface DiscoverySimilarBook {
  workId: string;
  bookId: string;
  title: string;
  author: string | null;
  imageUrl: string | null;
  rating: number | null;
  ratingsCount: number | null;
  pageCount: number | null;
  description: string | null;
}

/**
 * Which Goodreads work a title and author stand for. Shared by every reader, and keyed by the text
 * looked up rather than a book id, so editions of one work and reads known only from Hardcover
 * resolve once. A null work is a lookup that found nothing, kept so it is not repeated every run.
 */
export const discoveryWorkLookups = pgTable('discovery_work_lookups', {
  lookupKey: varchar('lookup_key', { length: 700 }).primaryKey(),
  workId: varchar('work_id', { length: 32 }),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
});

/** A work's "readers also enjoyed" list, best first. Shared by every reader. */
export const discoverySimilarLists = pgTable('discovery_similar_lists', {
  workId: varchar('work_id', { length: 32 }).primaryKey(),
  items: jsonb('items').$type<DiscoverySimilarBook[]>().notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Suggestions a reader asked not to see again. */
export const discoveryDismissals = pgTable(
  'discovery_dismissals',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workId: varchar('work_id', { length: 32 }).notNull(),
    title: varchar('title', { length: 1000 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.workId] })],
);

/**
 * A reader's Hardcover shelves as of their last refresh: what they finished, which shapes and
 * filters suggestions beyond the library, and what they already want to read.
 */
export const discoveryShelfEntries = pgTable(
  'discovery_shelf_entries',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: varchar('source', { length: 20 }).notNull(),
    externalId: varchar('external_id', { length: 64 }).notNull(),
    shelf: varchar('shelf', { length: 10 }).$type<'read' | 'want'>().notNull(),
    title: varchar('title', { length: 1000 }).notNull(),
    author: varchar('author', { length: 500 }),
    rating: real('rating'),
    finishedOn: date('finished_on', { mode: 'string' }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.source, t.externalId] }),
    index('discovery_shelf_entries_user_shelf_idx').on(t.userId, t.shelf),
    check('discovery_shelf_entries_shelf_chk', sql`${t.shelf} in ('read', 'want')`),
  ],
);

/** When a reader's suggestions were last refreshed, and how that run ended. */
export const discoveryUserState = pgTable(
  'discovery_user_state',
  {
    userId: integer('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastRefreshedAt: timestamp('last_refreshed_at', { withTimezone: true }),
    lastOutcome: varchar('last_outcome', { length: 10 }).$type<DiscoveryRunOutcome>(),
  },
  (t) => [check('discovery_user_state_outcome_chk', sql`${t.lastOutcome} is null or ${t.lastOutcome} in ('ok', 'blocked', 'failed')`)],
);

export type DiscoveryWorkLookup = typeof discoveryWorkLookups.$inferSelect;
export type DiscoverySimilarList = typeof discoverySimilarLists.$inferSelect;
export type DiscoveryDismissal = typeof discoveryDismissals.$inferSelect;
export type DiscoveryShelfEntry = typeof discoveryShelfEntries.$inferSelect;
export type NewDiscoveryShelfEntry = typeof discoveryShelfEntries.$inferInsert;
export type DiscoveryUserStateRow = typeof discoveryUserState.$inferSelect;
