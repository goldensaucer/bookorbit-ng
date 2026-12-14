import { sql } from 'drizzle-orm';
import { check, date, index, integer, jsonb, pgTable, serial, timestamp, unique, varchar } from 'drizzle-orm/pg-core';
import type {
  MagazineIssueCoverText,
  MagazineIssueDatePrecision,
  MagazineIssueInput,
  MagazineIssueKind,
  MagazineMetadataSource,
} from '@bookorbit/types';

import { users } from './auth';
import { books } from './books';

export const magazineMetadata = pgTable(
  'magazine_metadata',
  {
    id: serial('id').primaryKey(),
    bookId: integer('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    issueDate: date('issue_date', { mode: 'string' }),
    issueDatePrecision: varchar('issue_date_precision', { length: 10 }).$type<MagazineIssueDatePrecision>(),
    issueNumber: varchar('issue_number', { length: 20 }),
    issueVolume: varchar('issue_volume', { length: 20 }),
    issueKind: varchar('issue_kind', { length: 20 }).$type<MagazineIssueKind>().notNull().default('regular'),
    issueLabel: varchar('issue_label', { length: 255 }),
    issueEndDate: date('issue_end_date', { mode: 'string' }),
    issueNumberEnd: varchar('issue_number_end', { length: 20 }),
    issueEdition: varchar('issue_edition', { length: 60 }),
    source: varchar('source', { length: 20 }).$type<MagazineMetadataSource>().notNull().default('path'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdateFn(() => new Date()),
  },
  (t) => [
    unique('magazine_metadata_book_id_unique').on(t.bookId),
    index('magazine_metadata_issue_date_idx').on(t.issueDate),
    check(
      'magazine_metadata_issue_date_precision_chk',
      sql`${t.issueDatePrecision} is null or ${t.issueDatePrecision} in ('year', 'season', 'quarter', 'month', 'week', 'day')`,
    ),
    check('magazine_metadata_issue_kind_chk', sql`${t.issueKind} in ('regular', 'special', 'annual', 'compilation', 'supplement')`),
    check('magazine_metadata_source_chk', sql`${t.source} in ('path', 'embedded', 'manual')`),
    check(
      'magazine_metadata_issue_end_date_chk',
      sql`${t.issueEndDate} is null or (${t.issueDate} is not null and ${t.issueEndDate} > ${t.issueDate})`,
    ),
    check('magazine_metadata_issue_number_end_chk', sql`${t.issueNumberEnd} is null or ${t.issueNumber} is not null`),
  ],
);

export type MagazineMetadata = typeof magazineMetadata.$inferSelect;
export type NewMagazineMetadata = typeof magazineMetadata.$inferInsert;

/**
 * A reading of an issue's cover waiting for a person to accept or dismiss it on its magazine's page.
 * `issue` is null when the cover gave no date or number; the row still marks the cover as read, so a
 * later run does not pay to read it again. Accepting saves the issue through the editor and drops it.
 */
export const magazineIssueSuggestions = pgTable(
  'magazine_issue_suggestions',
  {
    id: serial('id').primaryKey(),
    bookId: integer('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    printed: jsonb('printed').$type<MagazineIssueCoverText>().notNull(),
    issue: jsonb('issue').$type<MagazineIssueInput>(),
    readBy: integer('read_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('magazine_issue_suggestions_book_id_unique').on(t.bookId)],
);

export type MagazineIssueSuggestionRow = typeof magazineIssueSuggestions.$inferSelect;
