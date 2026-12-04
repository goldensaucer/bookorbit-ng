import { sql } from 'drizzle-orm';
import { check, date, index, integer, pgTable, serial, timestamp, unique, varchar } from 'drizzle-orm/pg-core';
import type { MagazineIssueDatePrecision, MagazineIssueKind, MagazineMetadataSource } from '@bookorbit/types';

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
  ],
);

export type MagazineMetadata = typeof magazineMetadata.$inferSelect;
export type NewMagazineMetadata = typeof magazineMetadata.$inferInsert;
