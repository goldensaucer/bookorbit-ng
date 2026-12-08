import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { MagazineIssueCoverReading } from '@bookorbit/types';

import { DB } from '../../db';
import * as schema from '../../db/schema';
import { magazineIssueSuggestions, type MagazineIssueSuggestionRow } from '../../db/schema/magazine-metadata';

/** Cover readings waiting for review, one per issue. */
@Injectable()
export class MagazineIssueSuggestionRepository {
  constructor(@Inject(DB) private readonly db: NodePgDatabase<typeof schema>) {}

  /** Keeps the latest reading of an issue's cover. */
  async save(bookId: number, reading: MagazineIssueCoverReading, readBy: number | null): Promise<void> {
    await this.db
      .insert(magazineIssueSuggestions)
      .values({ bookId, printed: reading.printed, issue: reading.issue, readBy })
      .onConflictDoUpdate({
        target: magazineIssueSuggestions.bookId,
        set: { printed: reading.printed, issue: reading.issue, readBy, createdAt: sql`now()` },
      });
  }

  async exists(bookId: number): Promise<boolean> {
    const rows = await this.db
      .select({ id: magazineIssueSuggestions.id })
      .from(magazineIssueSuggestions)
      .where(eq(magazineIssueSuggestions.bookId, bookId))
      .limit(1);
    return rows.length > 0;
  }

  /**
   * Which of these issues have a reading waiting, each with whether its cover gave a date or number.
   * The list can hold a whole magazine's undated issues.
   */
  async findReadings(bookIds: readonly number[]): Promise<Map<number, boolean>> {
    if (bookIds.length === 0) return new Map();
    const rows = await this.db
      .select({ bookId: magazineIssueSuggestions.bookId, gaveIssue: sql<boolean>`${magazineIssueSuggestions.issue} IS NOT NULL` })
      .from(magazineIssueSuggestions)
      .where(sql`${magazineIssueSuggestions.bookId} = ANY(${sql.param([...bookIds])}::int[])`);
    return new Map(rows.map((row) => [row.bookId, row.gaveIssue]));
  }

  async findByBookIds(bookIds: readonly number[]): Promise<MagazineIssueSuggestionRow[]> {
    if (bookIds.length === 0) return [];
    return await this.db
      .select()
      .from(magazineIssueSuggestions)
      .where(inArray(magazineIssueSuggestions.bookId, [...bookIds]));
  }

  /** Resolves how many readings were dropped. */
  async deleteForBooks(bookIds: readonly number[]): Promise<number> {
    if (bookIds.length === 0) return 0;
    const rows = await this.db
      .delete(magazineIssueSuggestions)
      .where(inArray(magazineIssueSuggestions.bookId, [...bookIds]))
      .returning({ id: magazineIssueSuggestions.id });
    return rows.length;
  }
}
