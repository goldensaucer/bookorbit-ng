import type { MagazineIssue, MagazineIssueParse, MagazineMetadataSource } from '@bookorbit/types';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { bookSeriesMemberships } from '../../db/schema/series';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { DB } from '../../db';
import * as schema from '../../db/schema';
import { magazineMetadata, type MagazineMetadata } from '../../db/schema/magazine-metadata';

type Db = NodePgDatabase<typeof schema>;

export function toMagazineIssue(row: MagazineMetadata): MagazineIssue {
  return {
    issueDate: row.issueDate,
    precision: row.issueDatePrecision,
    issueNumber: row.issueNumber,
    issueVolume: row.issueVolume,
    kind: row.issueKind,
    label: row.issueLabel,
    source: row.source,
  };
}

@Injectable()
export class MagazineMetadataRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Stores an issue read from a file; an issue someone edited by hand is never overwritten. Resolves
   * true only when the stored issue was added or changed.
   */
  async upsertDetected(bookId: number, issue: MagazineIssueParse, source: Exclude<MagazineMetadataSource, 'manual'>): Promise<boolean> {
    const fields = {
      issueDate: issue.issueDate,
      issueDatePrecision: issue.precision,
      issueNumber: issue.issueNumber,
      issueVolume: issue.issueVolume,
      issueKind: issue.kind,
      issueLabel: issue.label,
      source,
    };
    const written = await this.db
      .insert(magazineMetadata)
      .values({ bookId, ...fields })
      .onConflictDoUpdate({
        target: magazineMetadata.bookId,
        set: { ...fields, updatedAt: new Date() },
        setWhere: and(
          ne(magazineMetadata.source, 'manual'),
          sql`(${magazineMetadata.issueDate}, ${magazineMetadata.issueDatePrecision}, ${magazineMetadata.issueNumber}, ${magazineMetadata.issueVolume}, ${magazineMetadata.issueKind}, ${magazineMetadata.issueLabel}, ${magazineMetadata.source})
            is distinct from (excluded.issue_date, excluded.issue_date_precision, excluded.issue_number, excluded.issue_volume, excluded.issue_kind, excluded.issue_label, excluded.source)`,
        ),
      })
      .returning({ id: magazineMetadata.id });
    return written.length > 0;
  }

  async findByBookId(bookId: number): Promise<MagazineIssue | null> {
    const [row] = await this.db.select().from(magazineMetadata).where(eq(magazineMetadata.bookId, bookId));
    return row ? toMagazineIssue(row) : null;
  }

  async findByBookIds(bookIds: readonly number[]): Promise<Map<number, MagazineIssue>> {
    if (bookIds.length === 0) return new Map();
    const rows = await this.db
      .select()
      .from(magazineMetadata)
      .where(inArray(magazineMetadata.bookId, [...bookIds]));
    return new Map(rows.map((row) => [row.bookId, toMagazineIssue(row)]));
  }

  /**
   * The series that are magazines. Their indexes are issue dates, so number gaps between them mean
   * nothing and are not reported.
   */
  async findMagazineSeriesIds(seriesIds: readonly number[]): Promise<Set<number>> {
    if (seriesIds.length === 0) return new Set();
    const rows = await this.db
      .selectDistinct({ seriesId: bookSeriesMemberships.seriesId })
      .from(bookSeriesMemberships)
      .innerJoin(magazineMetadata, eq(magazineMetadata.bookId, bookSeriesMemberships.bookId))
      .where(inArray(bookSeriesMemberships.seriesId, [...seriesIds]));
    return new Set(rows.map((row) => row.seriesId));
  }

  /** Puts each book's issue on its card in one query; books that are not magazine issues are left as they are. */
  async attachToCards(cards: Array<{ id: number; magazineIssue?: MagazineIssue | null }>): Promise<void> {
    const issues = await this.findByBookIds(cards.map((card) => card.id));
    if (issues.size === 0) return;
    for (const card of cards) {
      const issue = issues.get(card.id);
      if (issue) card.magazineIssue = issue;
    }
  }
}
