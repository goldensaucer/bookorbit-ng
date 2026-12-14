import { describe, expect, it } from 'vitest'
import type { MagazineIssue, MagazineIssueCoverReading } from '@bookorbit/types'
import { automaticIssueLabel, issueDateFromForm, issueFormFrom, issueFormProblems, issueInputFromForm, withCoverReading } from './issue-form'

function issue(overrides: Partial<MagazineIssue> = {}): MagazineIssue {
  return {
    issueDate: '2024-03-01',
    precision: 'month',
    issueNumber: null,
    issueVolume: null,
    kind: 'regular',
    label: 'March 2024',
    source: 'path',
    ...overrides,
  }
}

describe('issueFormFrom', () => {
  it('fills the fields an issue names and leaves a label its facts give empty, so it follows later changes', () => {
    expect(issueFormFrom(issue({ issueNumber: '142', label: 'March 2024 #142' }))).toMatchObject({
      precision: 'month',
      year: '2024',
      month: '3',
      issueNumber: '142',
      label: '',
    })
  })

  it('opens a double issue with its last month, also one stored before its end was kept', () => {
    const stored = issueFormFrom(issue({ issueDate: '2026-11-01', issueEndDate: '2026-12-01', label: 'November-December 2026' }))
    const older = issueFormFrom(issue({ issueDate: '1988-07-01', issueVolume: '1', label: 'July-August 1988 Vol. 1' }))
    const overNewYear = issueFormFrom(issue({ issueDate: '2024-12-01', label: 'December-January 2024-25' }))

    expect(stored).toMatchObject({ month: '11', endMonth: '12', label: '' })
    expect(older).toMatchObject({ month: '7', endMonth: '8', label: '' })
    expect(issueInputFromForm(older)).toMatchObject({ issueEndDate: '1988-08-01', label: null })
    expect(issueInputFromForm(overNewYear)).toMatchObject({ issueDate: '2024-12-01', issueEndDate: '2025-01-01', label: null })
  })

  it('opens a double issue dated by day, or numbered twice, with both halves', () => {
    const days = issueFormFrom(issue({ issueDate: '2025-11-08', precision: 'day', issueEndDate: '2025-11-14', label: '8-14 November 2025' }))
    const numbers = issueFormFrom(issue({ issueNumber: '7', issueNumberEnd: '8', label: 'March 2024 #7-8' }))

    expect(days).toMatchObject({ day: '2025-11-08', endDay: '2025-11-14', label: '' })
    expect(numbers).toMatchObject({ issueNumber: '7', issueNumberEnd: '8', label: '' })
  })

  it('keeps a label someone wrote', () => {
    expect(issueFormFrom(issue({ kind: 'special', label: 'Holiday Special' })).label).toBe('Holiday Special')
  })

  it('starts a file that named no issue blank, in the year it falls back to', () => {
    expect(issueFormFrom(null, 1991)).toMatchObject({ precision: '', year: '1991', issueNumber: '', kind: 'regular', label: '' })
  })

  it.each([
    ['2024-03-18', '2024', '12'],
    ['2024-12-30', '2025', '1'],
  ])('reads the week issue of %s as week %s/%s and back', (issueDate, year, week) => {
    const form = issueFormFrom(issue({ issueDate, precision: 'week', label: null }))

    expect(form).toMatchObject({ precision: 'week', year, week })
    expect(issueDateFromForm(form)).toEqual({ issueDate, precision: 'week' })
  })

  it('starts every period field where the issue falls, so a change of precision keeps it near its date', () => {
    expect(issueFormFrom(issue({ issueDate: '1997-07-01', label: 'July 1997' }))).toMatchObject({
      season: '6',
      quarter: '3',
      week: '27',
      day: '1997-07-01',
    })
    expect(issueFormFrom(issue({ issueDate: '1997-02-01', label: 'February 1997' }))).toMatchObject({ season: '1', quarter: '1' })
  })

  it('reads seasons and quarters by the month they start', () => {
    expect(issueFormFrom(issue({ issueDate: '2023-12-01', precision: 'season', label: 'Winter 2023-24' }))).toMatchObject({
      season: '12',
      year: '2023',
    })
    expect(issueFormFrom(issue({ issueDate: '2024-07-01', precision: 'quarter', label: 'Q3 2024' })).quarter).toBe('3')
  })
})

describe('issueDateFromForm', () => {
  const blank = issueFormFrom(null, 2024)

  it('dates each precision on the first day of its period', () => {
    expect(issueDateFromForm({ ...blank, precision: 'month', month: '6' })).toEqual({ issueDate: '2024-06-01', precision: 'month' })
    expect(issueDateFromForm({ ...blank, precision: 'season', season: '9' })).toEqual({ issueDate: '2024-09-01', precision: 'season' })
    expect(issueDateFromForm({ ...blank, precision: 'quarter', quarter: '2' })).toEqual({ issueDate: '2024-04-01', precision: 'quarter' })
    expect(issueDateFromForm({ ...blank, precision: 'year' })).toEqual({ issueDate: '2024-01-01', precision: 'year' })
    expect(issueDateFromForm({ ...blank, precision: 'day', day: '2024-02-29' })).toEqual({ issueDate: '2024-02-29', precision: 'day' })
    expect(issueDateFromForm(blank)).toEqual({ issueDate: null, precision: null })
  })

  it('makes no date of a short year, a missing day, or a week the year does not have', () => {
    expect(issueDateFromForm({ ...blank, precision: 'month', year: '24' })).toBeNull()
    expect(issueDateFromForm({ ...blank, precision: 'day', day: '' })).toBeNull()
    expect(issueDateFromForm({ ...blank, precision: 'week', year: '2023', week: '53' })).toBeNull()
    expect(issueDateFromForm({ ...blank, precision: 'week', year: '2020', week: '53' })).toEqual({ issueDate: '2020-12-28', precision: 'week' })
  })
})

describe('issueInputFromForm', () => {
  it('makes the issue to send, with an empty label left for the server to fill', () => {
    const form = { ...issueFormFrom(issue()), issueNumber: ' 142 ', kind: 'special' as const }

    expect(issueInputFromForm(form)).toEqual({
      issueDate: '2024-03-01',
      precision: 'month',
      issueNumber: '142',
      issueVolume: null,
      kind: 'special',
      label: null,
      issueEndDate: null,
      issueNumberEnd: null,
    })
    expect(automaticIssueLabel(form)).toBe('March 2024 #142')
  })

  it('sends both halves of a double issue and labels it from them', () => {
    const months = { ...issueFormFrom(issue({ issueDate: '2024-12-01', label: 'December 2024' })), endMonth: '1' }
    const days = { ...issueFormFrom(issue({ issueDate: '2025-11-29', precision: 'day', label: '29 November 2025' })), endDay: '2025-12-05' }
    const numbers = { ...issueFormFrom(issue()), issueNumber: '7', issueNumberEnd: '08' }

    expect(issueInputFromForm(months)).toMatchObject({ issueDate: '2024-12-01', issueEndDate: '2025-01-01' })
    expect(automaticIssueLabel(months)).toBe('December-January 2024-25')
    expect(issueInputFromForm(days)).toMatchObject({ issueDate: '2025-11-29', issueEndDate: '2025-12-05' })
    expect(automaticIssueLabel(days)).toBe('29 November-5 December 2025')
    expect(issueInputFromForm(numbers)).toMatchObject({ issueNumber: '7', issueNumberEnd: '08' })
    expect(automaticIssueLabel(numbers)).toBe('March 2024 #7-08')
  })

  it('reads a last month that is the first as a single issue, and drops an end the precision does not take', () => {
    const sameMonth = { ...issueFormFrom(issue()), endMonth: '3' }
    const season = { ...issueFormFrom(issue()), precision: 'season' as const, endMonth: '4', endDay: '2024-04-01' }

    expect(issueInputFromForm(sameMonth)).toMatchObject({ issueEndDate: null })
    expect(issueInputFromForm(season)).toMatchObject({ precision: 'season', issueEndDate: null })
  })

  it('makes nothing while the second half does not follow the first, and says which field', () => {
    const days = { ...issueFormFrom(issue({ issueDate: '2025-11-08', precision: 'day', label: '8 November 2025' })), endDay: '2025-11-08' }
    const numbers = { ...issueFormFrom(issue()), issueNumber: '8', issueNumberEnd: '7' }
    const alone = { ...issueFormFrom(issue()), issueNumberEnd: '8' }

    expect(issueInputFromForm(days)).toBeNull()
    expect(issueFormProblems(days)).toMatchObject({ date: false, endDate: true })
    expect(issueInputFromForm(numbers)).toBeNull()
    expect(issueFormProblems(numbers)).toMatchObject({ issueNumber: false, issueNumberEnd: true })
    expect(issueFormProblems(alone).issueNumberEnd).toBe(true)
  })

  it('makes nothing while a number is not whole, and says which field', () => {
    const form = { ...issueFormFrom(issue()), issueVolume: '3b' }

    expect(issueInputFromForm(form)).toBeNull()
    expect(issueFormProblems(form)).toEqual({ date: false, endDate: false, issueNumber: false, issueNumberEnd: false, issueVolume: true })
  })
})

describe('withCoverReading', () => {
  function reading(found: Partial<MagazineIssueCoverReading['issue'] & object> | null, kind: string | null = null): MagazineIssueCoverReading {
    const printed = { date: null, number: null, volume: null, kind }
    if (!found) return { printed, issue: null }
    return { printed, issue: { issueDate: null, precision: null, issueNumber: null, issueVolume: null, kind: 'regular', label: null, ...found } }
  }

  it('fills the date and both months of a double issue where the cover printed them, keeping the rest', () => {
    const form = issueFormFrom(issue({ issueVolume: '268', label: 'Holiday 1999' }))
    const next = withCoverReading(
      form,
      reading({ issueDate: '2020-11-01', precision: 'month', issueEndDate: '2020-12-01', label: 'November-December 2020' }),
    )

    expect(next).toMatchObject({ precision: 'month', year: '2020', month: '11', endMonth: '12', issueVolume: '268', label: '' })
    expect(automaticIssueLabel(next)).toBe('November-December 2020 Vol. 268')
    expect(form.month).not.toBe('11')
  })

  it('takes both numbers of a double issue the cover printed, and clears a second number it did not', () => {
    const form = { ...issueFormFrom(issue()), issueNumber: '5', issueNumberEnd: '6' }

    expect(withCoverReading(form, reading({ issueNumber: '7', issueNumberEnd: '8' }))).toMatchObject({ issueNumber: '7', issueNumberEnd: '8' })
    expect(withCoverReading(form, reading({ issueNumber: '9' }))).toMatchObject({ issueNumber: '9', issueNumberEnd: '' })
    expect(withCoverReading(form, reading({ issueVolume: '3' }))).toMatchObject({ issueNumber: '5', issueNumberEnd: '6', issueVolume: '3' })
  })

  it('takes a label the facts do not give as read, with the numbers the form ends with, and leaves a plain date unlabelled', () => {
    const form = issueFormFrom(issue({ issueVolume: '268' }))
    const printedVolume = withCoverReading(
      form,
      reading({ issueDate: '2024-09-01', precision: 'season', issueVolume: '22', label: 'Herbst 2024 Vol. 22' }),
    )
    expect(printedVolume).toMatchObject({ issueVolume: '22', label: 'Herbst 2024 Vol. 22' })
    const keptVolume = withCoverReading(form, reading({ issueDate: '2024-09-01', precision: 'season', label: 'Herbst 2024' }))
    expect(keptVolume).toMatchObject({ issueVolume: '268', label: 'Herbst 2024 Vol. 268' })

    const plainMonth = withCoverReading(form, reading({ issueDate: '2020-11-01', precision: 'month', label: 'November 2020' }))
    expect(plainMonth.label).toBe('')
  })

  it('keeps the date when the cover printed only a number, and a kind the parser did not know', () => {
    const form = issueFormFrom(issue({ kind: 'special' }))
    const next = withCoverReading(form, reading({ issueNumber: '142' }, "Collector's Edition"))

    expect(next).toMatchObject({ precision: form.precision, month: form.month, issueNumber: '142', kind: 'special' })
    expect(withCoverReading(form, reading({ issueNumber: '1', kind: 'annual' }, 'Annual')).kind).toBe('annual')
    expect(withCoverReading(form, reading(null))).toBe(form)
  })

  it('reads a lone figure the issue already holds as its other field as the same issue, not a second number', () => {
    const volume = issueFormFrom(issue({ issueDate: null, precision: null, issueVolume: '284', label: 'Vol. 284' }))
    const dated = withCoverReading(volume, reading({ issueDate: '2012-11-01', precision: 'month', issueNumber: '284', label: 'November 2012 #284' }))
    expect(dated).toMatchObject({ precision: 'month', year: '2012', month: '11', issueNumber: '', issueVolume: '284', label: '' })
    expect(automaticIssueLabel(dated)).toBe('November 2012 Vol. 284')

    const range = withCoverReading(
      volume,
      reading({ issueDate: '2012-01-01', precision: 'month', issueEndDate: '2012-02-01', issueNumber: '284', label: 'January-February 2012 #284' }),
    )
    expect(range).toMatchObject({ issueNumber: '', issueVolume: '284', endMonth: '2', label: '' })
    expect(automaticIssueLabel(range)).toBe('January-February 2012 Vol. 284')

    const padded = withCoverReading(volume, reading({ issueNumber: '0284' }))
    expect(padded).toMatchObject({ issueNumber: '', issueVolume: '284' })

    const numbered = issueFormFrom(issue({ issueDate: null, precision: null, issueNumber: '12', label: '#12' }))
    expect(withCoverReading(numbered, reading({ issueVolume: '12' }))).toMatchObject({ issueNumber: '12', issueVolume: '' })
  })

  it('takes a different figure as the number beside the volume, and names both', () => {
    const volume = issueFormFrom(issue({ issueDate: null, precision: null, issueVolume: '5', label: 'Vol. 5' }))
    const next = withCoverReading(
      volume,
      reading({ issueDate: '2012-01-01', precision: 'month', issueEndDate: '2012-02-01', issueNumber: '3', label: 'January-February 2012 #3' }),
    )

    expect(next).toMatchObject({ issueNumber: '3', issueVolume: '5', endMonth: '2', label: '' })
    expect(automaticIssueLabel(next)).toBe('January-February 2012 Vol. 5 No. 3')
  })
})
