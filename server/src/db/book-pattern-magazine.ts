import { sql } from 'drizzle-orm';
import type { PatternMagazineIssue } from '../common/utils/pattern-tokens.utils';
import { books, libraries, magazineMetadata } from './schema';

export const patternMagazineIssue = sql<PatternMagazineIssue | null>`(
  select jsonb_build_object(
    'issueDate', ${magazineMetadata.issueDate}, 'precision', ${magazineMetadata.issueDatePrecision},
    'issueNumber', ${magazineMetadata.issueNumber}, 'issueVolume', ${magazineMetadata.issueVolume},
    'kind', ${magazineMetadata.issueKind}, 'label', ${magazineMetadata.issueLabel},
    'source', ${magazineMetadata.source},
    'issueEndDate', ${magazineMetadata.issueEndDate}, 'issueNumberEnd', ${magazineMetadata.issueNumberEnd},
    'issueEdition', ${magazineMetadata.issueEdition},
    'sectionWords', case when ${magazineMetadata.issueKind} = 'supplement' and ${magazineMetadata.issueEdition} is not null then (
      select section_library.newspaper_section_words from ${libraries} section_library where section_library.id = ${books.libraryId}
    ) end
  )
  from ${magazineMetadata}
  where ${magazineMetadata.bookId} = ${books.id}
)`;
