import type { MagazineIssueParse, RegexMetadataFields } from '@bookorbit/types';

/** Whether a path said anything at all; an issue with a magazine but no date still joins its magazine, and sorts last. */
export function isUsefulMagazineIssue(issue: MagazineIssueParse): boolean {
  return issue.magazineName !== null || issue.issueDate !== null || issue.issueNumber !== null || issue.issueVolume !== null;
}

/**
 * The book fields an issue sets. The magazine is the series and the sort key its index, so every
 * series view, OPDS feed and "next issue" lists issues by date without knowing about magazines.
 */
export function magazineIssueMetadataFields(issue: MagazineIssueParse): RegexMetadataFields {
  const fields: RegexMetadataFields = {};
  if (issue.magazineName && issue.label) fields.title = `${issue.magazineName} - ${issue.label}`;
  if (issue.magazineName) {
    fields.seriesName = issue.magazineName;
    if (issue.sortKey) fields.seriesIndex = issue.sortKey;
  }
  if (issue.issueDate) {
    fields.publishedYear = Number(issue.issueDate.slice(0, 4));
    fields.publishedDate = issue.issueDate;
  }
  return fields;
}
