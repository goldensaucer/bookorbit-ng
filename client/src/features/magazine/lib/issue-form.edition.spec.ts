import { describe, expect, it } from 'vitest'
import type { MagazineIssue } from '@bookorbit/types'
import { automaticIssueLabel, hasIssueEditionProblem, issueFormFrom, issueInputFromForm } from './issue-form'

const sport: MagazineIssue = {
  issueDate: '2025-11-08',
  precision: 'day',
  issueNumber: null,
  issueVolume: null,
  kind: 'supplement',
  label: '8 November 2025 · Sport',
  source: 'path',
  issueEdition: 'Sport',
}
const { issueEdition: _edition, ...paper } = { ...sport, kind: 'regular' as const, label: '8 November 2025' }

/** A newspaper's edition in the issue editor's form. */
describe('issue form edition', () => {
  it('opens on the edition an issue has, and leaves the label to follow it', () => {
    expect(issueFormFrom(sport)).toMatchObject({ edition: 'Sport', kind: 'supplement', label: '' })
    expect(issueFormFrom(paper)).not.toHaveProperty('edition')
  })

  it('names the edition in the label the facts give', () => {
    const form = issueFormFrom(sport)

    expect(automaticIssueLabel(form)).toBe('8 November 2025 · Sport')
    expect(automaticIssueLabel({ ...form, edition: ' Racing ' })).toBe('8 November 2025 · Racing')
    expect(automaticIssueLabel({ ...form, edition: '' })).toBe('8 November 2025')
  })

  it('sends the edition trimmed, and no edition at all for an issue without one', () => {
    expect(issueInputFromForm({ ...issueFormFrom(sport), edition: '  Evening Edition ' })).toMatchObject({
      issueDate: '2025-11-08',
      kind: 'supplement',
      issueEdition: 'Evening Edition',
    })
    expect(issueInputFromForm({ ...issueFormFrom(sport), edition: ' ' })).not.toHaveProperty('issueEdition')
    expect(issueInputFromForm(issueFormFrom(paper))).not.toHaveProperty('issueEdition')
  })

  it('refuses an edition a file name could not hold', () => {
    const form = issueFormFrom(sport)

    const refused = ['Sport / Racing', '2025', 'x'.repeat(61), ': Late']
    const taken = ['Sport & Racing', '2nd Edition', "Reader's Choice", '', '  ']

    expect(refused.map((edition) => hasIssueEditionProblem({ ...form, edition }))).toEqual([true, true, true, true])
    expect(refused.map((edition) => issueInputFromForm({ ...form, edition }))).toEqual([null, null, null, null])
    expect(taken.map((edition) => hasIssueEditionProblem({ ...form, edition }))).toEqual([false, false, false, false, false])
    expect(hasIssueEditionProblem(issueFormFrom(paper))).toBe(false)
  })
})
