import type { MagazineIssueCoverText, MagazineIssueInput, MagazineIssueSuggestion } from '@bookorbit/types'
import { automaticIssueLabel, issueFormFrom, issueInputFromForm, withCoverReading } from './issue-form'

export interface AcceptedIssue {
  input: MagazineIssueInput
  label: string | null
}

/**
 * What accepting a cover reading saves: the issue as it stands with what the cover printed filled
 * in, exactly as the issue editor would fill it. Null when the cover gave no date or number, or none
 * the issue does not already hold: saving that would only turn the issue into a hand edit.
 */
export function acceptedIssue(suggestion: MagazineIssueSuggestion): AcceptedIssue | null {
  if (!suggestion.reading.issue) return null
  const { book } = suggestion
  const held = issueFormFrom(book.magazineIssue ?? null, book.publishedYear ?? null)
  const form = withCoverReading(held, suggestion.reading)
  const input = issueInputFromForm(form)
  if (!input || sameIssue(input, issueInputFromForm(held))) return null
  return { input, label: form.label.trim() || automaticIssueLabel(form) }
}

function sameIssue(a: MagazineIssueInput, b: MagazineIssueInput | null): boolean {
  return (
    b !== null &&
    a.issueDate === b.issueDate &&
    a.precision === b.precision &&
    a.issueNumber === b.issueNumber &&
    a.issueVolume === b.issueVolume &&
    (a.issueEndDate ?? null) === (b.issueEndDate ?? null) &&
    (a.issueNumberEnd ?? null) === (b.issueNumberEnd ?? null) &&
    a.kind === b.kind &&
    a.label === b.label
  )
}

/** A reading that gave a date or number with nothing to accept, which the review list counts with the blank ones. */
export function isUnchangedReading(suggestion: MagazineIssueSuggestion): boolean {
  return suggestion.reading.issue !== null && acceptedIssue(suggestion) === null
}

/** The words the cover printed, in the order the issue editor lists them. */
export function printedWords(printed: MagazineIssueCoverText): string[] {
  return [printed.date, printed.number, printed.volume, printed.kind].filter((text): text is string => text !== null)
}
