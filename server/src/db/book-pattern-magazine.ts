import { sql } from 'drizzle-orm';
import type { PatternMagazineIssue } from '../common/utils/pattern-tokens.utils';
import { books, magazineMetadata } from './schema';

export const patternMagazineIssue = sql<PatternMagazineIssue | null>`(
  select jsonb_build_object(
    'issueDate', ${magazineMetadata.issueDate}, 'precision', ${magazineMetadata.issueDatePrecision},
    'issueNumber', ${magazineMetadata.issueNumber}, 'issueVolume', ${magazineMetadata.issueVolume},
    'kind', ${magazineMetadata.issueKind}, 'label', ${magazineMetadata.issueLabel},
    'source', ${magazineMetadata.source},
    'issueEndDate', ${magazineMetadata.issueEndDate}, 'issueNumberEnd', ${magazineMetadata.issueNumberEnd},
    'issueEdition', ${magazineMetadata.issueEdition}
  )
  from ${magazineMetadata}
  where ${magazineMetadata.bookId} = ${books.id}
)`;
