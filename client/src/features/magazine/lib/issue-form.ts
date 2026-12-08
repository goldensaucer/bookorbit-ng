import {
  isMagazineIssuePeriodStart,
  magazineIssueLabel,
  magazineIssueNumberLabel,
  MAGAZINE_ISSUE_NUMBER_PATTERN,
  type MagazineIssue,
  type MagazineIssueCoverReading,
  type MagazineIssueDatePrecision,
  type MagazineIssueInput,
  type MagazineIssueKind,
} from '@bookorbit/types'

/** The issue editor's fields, all as text the way inputs hold them. An empty precision means no date. */
export interface IssueForm {
  precision: MagazineIssueDatePrecision | ''
  /** `YYYY-MM-DD`, for a day issue. */
  day: string
  year: string
  /** 1 to 12. */
  month: string
  /** The month a season starts: 1 (winter), 3, 6, 9, or 12 (a winter that runs into the next year). */
  season: string
  /** 1 to 4. */
  quarter: string
  /** ISO week, 1 to 53. */
  week: string
  issueNumber: string
  issueVolume: string
  kind: MagazineIssueKind
  /** Empty for the label the issue's facts give. */
  label: string
}

const DAY = 86_400_000
const SEASON_START_MONTHS = [1, 3, 6, 9, 12] as const

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function isoWeekOf(isoDate: string): { year: number; week: number } {
  const date = new Date(`${isoDate}T00:00:00Z`)
  const thursday = new Date(date.getTime() + (3 - ((date.getUTCDay() + 6) % 7)) * DAY)
  const year = thursday.getUTCFullYear()
  const jan4 = Date.UTC(year, 0, 4)
  const weekOneThursday = jan4 + (3 - ((new Date(jan4).getUTCDay() + 6) % 7)) * DAY
  return { year, week: Math.round((thursday.getTime() - weekOneThursday) / (7 * DAY)) + 1 }
}

/** The Monday that starts an ISO week, or null for a week the year does not have. */
function isoWeekStart(year: number, week: number): string | null {
  const jan4 = Date.UTC(year, 0, 4)
  const monday = new Date(jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY + (week - 1) * 7 * DAY)
  const date = `${monday.getUTCFullYear()}-${pad(monday.getUTCMonth() + 1)}-${pad(monday.getUTCDate())}`
  const back = isoWeekOf(date)
  return back.year === year && back.week === week ? date : null
}

/** The form for an issue, or a blank one dated in `fallbackYear` (or this year) for a file that named none. */
export function issueFormFrom(issue: MagazineIssue | null, fallbackYear: number | null = null): IssueForm {
  const form: IssueForm = {
    precision: '',
    day: '',
    year: String(fallbackYear ?? new Date().getFullYear()),
    month: '1',
    season: '3',
    quarter: '1',
    week: '1',
    issueNumber: issue?.issueNumber ?? '',
    issueVolume: issue?.issueVolume ?? '',
    kind: issue?.kind ?? 'regular',
    label: '',
  }
  if (issue?.issueDate && issue.precision) {
    const year = Number(issue.issueDate.slice(0, 4))
    const month = Number(issue.issueDate.slice(5, 7))
    const { year: weekYear, week } = isoWeekOf(issue.issueDate)
    form.precision = issue.precision
    form.year = String(issue.precision === 'week' ? weekYear : year)
    form.month = String(month)
    form.day = issue.issueDate
    // Every period field starts where the issue falls, so a change of precision keeps it near its date.
    form.season = String(SEASON_START_MONTHS.filter((start) => start <= month).at(-1) ?? 1)
    form.quarter = String(Math.floor((month - 1) / 3) + 1)
    form.week = String(week)
  }
  // A label the facts would give again stays empty, so it follows later changes; one someone or a range wrote stays.
  if (issue?.label && issue.label !== magazineIssueLabel(issue)) form.label = issue.label
  return form
}

/**
 * The form with a cover reading filled in: the date (and the label it gives, such as a double issue's
 * range), number and volume where the cover printed them, and the kind where its words name one the
 * parser knows. The fields the cover did not print keep what the form held, and a range label names
 * the number and volume the form ends with, as one read from a file name would.
 */
export function withCoverReading(form: IssueForm, reading: MagazineIssueCoverReading): IssueForm {
  const issue = reading.issue
  if (!issue) return form
  const read = issueFormFrom({ ...issue, source: 'manual' })
  const next = { ...form }
  if (issue.issueDate) {
    Object.assign(next, {
      precision: read.precision,
      day: read.day,
      year: read.year,
      month: read.month,
      season: read.season,
      quarter: read.quarter,
      week: read.week,
    })
    next.label = read.label
  }
  const printed = coverNumbers(form, issue)
  if (printed.issueNumber) next.issueNumber = printed.issueNumber
  if (printed.issueVolume) next.issueVolume = printed.issueVolume
  if (issue.kind !== 'regular') next.kind = issue.kind
  if (issue.issueDate && next.label) {
    const kept = magazineIssueNumberLabel(numberField(next.issueNumber) ?? null, numberField(next.issueVolume) ?? null)
    next.label = renumberedLabel(next.label, magazineIssueNumberLabel(issue.issueNumber, issue.issueVolume), kept)
  }
  return next
}

/**
 * The number and volume a cover reading adds. A cover that prints a lone figure the form already holds
 * in its other field, such as the "284" in the corner of the issue a file named "Vol. 284", names that
 * same issue again rather than a second number.
 */
function coverNumbers(form: IssueForm, issue: MagazineIssueInput): Pick<MagazineIssueInput, 'issueNumber' | 'issueVolume'> {
  const { issueNumber, issueVolume } = issue
  if (issueNumber && !issueVolume && sameNumber(issueNumber, form.issueVolume)) return { issueNumber: null, issueVolume: null }
  if (issueVolume && !issueNumber && sameNumber(issueVolume, form.issueNumber)) return { issueNumber: null, issueVolume: null }
  return { issueNumber, issueVolume }
}

function sameNumber(read: string, held: string): boolean {
  const a = read.trim()
  const b = held.trim()
  if (!a || !b) return false
  return a === b || (/^\d+$/.test(a) && /^\d+$/.test(b) && Number(a) === Number(b))
}

/** A range label read off a cover, its numbers swapped for the ones the form ends with. */
function renumberedLabel(label: string, printed: string | null, kept: string | null): string {
  if (!printed) return kept ? `${label} ${kept}` : label
  if (!label.endsWith(` ${printed}`)) return label
  const dated = label.slice(0, -printed.length - 1)
  return kept ? `${dated} ${kept}` : dated
}

/** The date the form names, as an issue stores it, or null when a field does not make one. */
export function issueDateFromForm(form: IssueForm): Pick<MagazineIssueInput, 'issueDate' | 'precision'> | null {
  if (form.precision === '') return { issueDate: null, precision: null }
  if (form.precision === 'day') {
    return isMagazineIssuePeriodStart(form.day, 'day') ? { issueDate: form.day, precision: 'day' } : null
  }
  if (!/^\d{4}$/.test(form.year.trim())) return null
  const year = Number(form.year)
  let issueDate: string | null
  switch (form.precision) {
    case 'week':
      issueDate = /^\d{1,2}$/.test(form.week.trim()) ? isoWeekStart(year, Number(form.week)) : null
      break
    case 'month':
      issueDate = `${year}-${pad(Number(form.month))}-01`
      break
    case 'season':
      issueDate = `${year}-${pad(Number(form.season))}-01`
      break
    case 'quarter':
      issueDate = `${year}-${pad((Number(form.quarter) - 1) * 3 + 1)}-01`
      break
    case 'year':
      issueDate = `${year}-01-01`
      break
  }
  return issueDate && isMagazineIssuePeriodStart(issueDate, form.precision) ? { issueDate, precision: form.precision } : null
}

function numberField(value: string): string | null | undefined {
  const trimmed = value.trim()
  if (!trimmed) return null
  return MAGAZINE_ISSUE_NUMBER_PATTERN.test(trimmed) ? trimmed : undefined
}

/** Which fields keep the form from making an issue. */
export interface IssueFormProblems {
  date: boolean
  issueNumber: boolean
  issueVolume: boolean
}

export function issueFormProblems(form: IssueForm): IssueFormProblems {
  return {
    date: issueDateFromForm(form) === null,
    issueNumber: numberField(form.issueNumber) === undefined,
    issueVolume: numberField(form.issueVolume) === undefined,
  }
}

/** The issue the form makes, or null while a field does not read. */
export function issueInputFromForm(form: IssueForm): MagazineIssueInput | null {
  const date = issueDateFromForm(form)
  const issueNumber = numberField(form.issueNumber)
  const issueVolume = numberField(form.issueVolume)
  if (!date || issueNumber === undefined || issueVolume === undefined) return null
  return { ...date, issueNumber, issueVolume, kind: form.kind, label: form.label.trim() || null }
}

/** The label the form's facts give, for when its own label is left empty. */
export function automaticIssueLabel(form: IssueForm): string | null {
  const date = issueDateFromForm(form)
  return magazineIssueLabel({
    issueDate: date?.issueDate ?? null,
    precision: date?.precision ?? null,
    issueNumber: numberField(form.issueNumber) ?? null,
    issueVolume: numberField(form.issueVolume) ?? null,
  })
}
