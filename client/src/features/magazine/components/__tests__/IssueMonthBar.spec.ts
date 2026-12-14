import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { IssueMonths, IssuePeriod } from '@bookorbit/types'
import IssueMonthBar from '../IssueMonthBar.vue'

const run: IssueMonths = {
  months: [
    { year: 2024, month: 11, count: 26 },
    { year: 2024, month: 12, count: 25 },
    { year: 2025, month: 1, count: 27 },
    { year: 2025, month: 3, count: 1240 },
  ],
  undated: 2,
}

function mountBar(props: Partial<{ issueMonths: IssueMonths; period: IssuePeriod | null; busy: boolean }> = {}) {
  return mount(IssueMonthBar, { props: { issueMonths: run, period: '2025-03', ...props } })
}

describe('IssueMonthBar', () => {
  it('names itself, and offers the years of the run and the undated issues', () => {
    const wrapper = mountBar()

    expect(wrapper.get('nav').attributes('aria-label')).toBe('Browse by month')
    expect(wrapper.findAll('[data-year]').map((button) => button.text())).toEqual(['2024', '2025'])
    expect(wrapper.get('[data-year="2025"]').attributes('aria-current')).toBe('true')
    expect(wrapper.get('[data-year="2024"]').attributes('aria-current')).toBeUndefined()
    expect(wrapper.get('[data-testid="issue-month-undated"]').text()).toBe('Undated')
  })

  it('shows the twelve months of the year in view with their counts, and the month the page lists', () => {
    const wrapper = mountBar()
    const months = wrapper.findAll('[data-period]')

    expect(months).toHaveLength(12)
    expect(months.map((button) => button.text()).slice(0, 3)).toEqual(['Jan27', 'Feb', 'Mar1,240'])
    expect(wrapper.get('[data-period="2025-03"]').attributes('aria-current')).toBe('true')
    expect(wrapper.get('[data-period="2025-03"]').attributes('aria-label')).toBe('March 2025: 1,240 issues')
    expect(wrapper.get('[data-period="2025-02"]').attributes('aria-label')).toBe('February 2025: no issues')
  })

  it('cannot open a month with no issues', async () => {
    const wrapper = mountBar()
    const february = wrapper.get('[data-period="2025-02"]')

    expect(february.attributes('disabled')).toBeDefined()
    await february.trigger('click')

    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('asks for a clicked month, and not for the one already listed', async () => {
    const wrapper = mountBar()

    await wrapper.get('[data-period="2025-01"]').trigger('click')
    await wrapper.get('[data-period="2025-03"]').trigger('click')

    expect(wrapper.emitted('select')).toEqual([['2025-01']])
  })

  it("opens a year on the month in view, or that year's nearest month with issues", async () => {
    const december = mountBar({ issueMonths: { ...run, months: [...run.months, { year: 2025, month: 12, count: 3 }] }, period: '2025-12' })
    const january = mountBar({ period: '2025-01' })

    await december.get('[data-year="2024"]').trigger('click')
    await january.get('[data-year="2024"]').trigger('click')

    expect(december.emitted('select')).toEqual([['2024-12']])
    expect(january.emitted('select')).toEqual([['2024-11']])
  })

  it('steps to the older and newer month with issues, stopping at the ends of the run', async () => {
    const wrapper = mountBar({ period: '2025-01' })

    await wrapper.get('[data-testid="issue-month-older"]').trigger('click')
    await wrapper.get('[data-testid="issue-month-newer"]').trigger('click')

    expect(wrapper.emitted('select')).toEqual([['2024-12'], ['2025-03']])
    expect(mountBar({ period: '2025-03' }).get('[data-testid="issue-month-newer"]').attributes('disabled')).toBeDefined()
    expect(mountBar({ period: '2024-11' }).get('[data-testid="issue-month-older"]').attributes('disabled')).toBeDefined()
  })

  it('lists the undated issues on request, keeping the latest year on show for the way back', async () => {
    const wrapper = mountBar()

    await wrapper.get('[data-testid="issue-month-undated"]').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['undated']])

    await wrapper.setProps({ period: 'undated' })
    expect(wrapper.get('[data-testid="issue-month-undated"]').attributes('aria-current')).toBe('true')
    expect(wrapper.findAll('[data-period]')[0]!.attributes('data-period')).toBe('2025-01')
    expect(wrapper.find('[data-period][aria-current="true"]').exists()).toBe(false)
  })

  it('offers no undated button when every issue has a date', () => {
    expect(
      mountBar({ issueMonths: { ...run, undated: 0 } })
        .find('[data-testid="issue-month-undated"]')
        .exists(),
    ).toBe(false)
  })

  it('takes no other month while one is loading', async () => {
    const wrapper = mountBar({ busy: true })

    await wrapper.get('[data-period="2025-01"]').trigger('click')
    await wrapper.get('[data-year="2024"]').trigger('click')

    expect(wrapper.emitted('select')).toBeUndefined()
    expect(wrapper.get('[data-testid="issue-month-older"]').attributes('disabled')).toBeDefined()
  })
})
