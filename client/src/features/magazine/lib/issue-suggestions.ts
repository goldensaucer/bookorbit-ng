import type { MagazineIssueCoverText, MagazineIssueInput, MagazineIssueSuggestion } from '@bookorbit/types'
import { automaticIssueLabel, issueFormFrom, issueInputFromForm, withCoverReading } from './issue-form'

export interface AcceptedIssue {
  input: MagazineIssueInput
  label: string | null
}

/**
 * What accepting a cover reading saves: the issue as it stands with what the cover printed filled
 * in, exactly as the issue editor would fill it. Null when the cover gave no date or number.
 */
export function acceptedIssue(suggestion: MagazineIssueSuggestion): AcceptedIssue | null {
  if (!suggestion.reading.issue) return null
  const { book } = suggestion
  const form = withCoverReading(issueFormFrom(book.magazineIssue ?? null, book.publishedYear ?? null), suggestion.reading)
  const input = issueInputFromForm(form)
  return input ? { input, label: form.label.trim() || automaticIssueLabel(form) } : null
}

/** The words the cover printed, in the order the issue editor lists them. */
export function printedWords(printed: MagazineIssueCoverText): string[] {
  return [printed.date, printed.number, printed.volume, printed.kind].filter((text): text is string => text !== null)
}
