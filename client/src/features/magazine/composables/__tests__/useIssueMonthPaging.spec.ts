import { describe, expect, it } from 'vitest'
import type { IssueMonths } from '@bookorbit/types'
import { useIssueMonthPaging } from '../useIssueMonthPaging'

const run: IssueMonths = { months: [{ year: 2025, month: 11, count: 130 }], undated: 0 }

describe('useIssueMonthPaging', () => {
  it('starts with no months and no pick, so a first page leaves the month to the server', () => {
    const paging = useIssueMonthPaging()

    expect(paging.issueMonths.value).toBeNull()
    expect(paging.period.value).toBeNull()
    expect(paging.chosenIn('42||')).toBeNull()
  })

  it('takes the months and the listed month a first page reports, and clears them', () => {
    const paging = useIssueMonthPaging()

    paging.listed('42||', { issueMonths: run, issuePeriod: '2025-11' })
    expect(paging.issueMonths.value).toEqual(run)
    expect(paging.period.value).toBe('2025-11')

    paging.listed('42||', { issueMonths: undefined, issuePeriod: undefined })
    expect([paging.issueMonths.value, paging.period.value]).toEqual([null, null])
    paging.listed('42||', { issueMonths: run, issuePeriod: '2025-11' })
    paging.listed('42||', null)
    expect([paging.issueMonths.value, paging.period.value]).toEqual([null, null])
  })

  it('asks for the picked month while the listing stays the same', () => {
    const paging = useIssueMonthPaging()
    paging.listed('42|3|', { issueMonths: run, issuePeriod: '2025-11' })

    paging.choose('2025-10')

    expect(paging.chosenIn('42|3|')).toBe('2025-10')
    expect(paging.chosenIn('42|3|')).toBe('2025-10')
  })

  it('drops a pick made in another library or kind, for good', () => {
    const paging = useIssueMonthPaging()
    paging.listed('42|3|', { issueMonths: run, issuePeriod: '2025-11' })
    paging.choose('2025-10')

    expect(paging.chosenIn('42|4|')).toBeNull()
    expect(paging.chosenIn('42|3|')).toBeNull()
  })
})
