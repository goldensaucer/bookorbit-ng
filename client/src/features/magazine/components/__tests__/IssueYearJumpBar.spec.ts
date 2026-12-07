import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import IssueYearJumpBar from '../IssueYearJumpBar.vue'

function mountBar(props: Partial<{ years: number[]; activeYear: number | null; jumpingYear: number | null }> = {}) {
  return mount(IssueYearJumpBar, { props: { years: [2026, 2025, 2024], activeYear: null, jumpingYear: null, ...props } })
}

describe('IssueYearJumpBar', () => {
  it('names itself and offers each year as a button', () => {
    const wrapper = mountBar()

    expect(wrapper.get('nav').attributes('aria-label')).toBe('Jump to year')
    expect(wrapper.findAll('button').map((button) => button.text())).toEqual(['2026', '2025', '2024'])
  })

  it('marks the year in view and the year being loaded', () => {
    const wrapper = mountBar({ activeYear: 2025, jumpingYear: 2024 })

    expect(wrapper.get('[data-year="2025"]').attributes('aria-current')).toBe('true')
    expect(wrapper.get('[data-year="2026"]').attributes('aria-current')).toBeUndefined()
    expect(wrapper.get('[data-year="2024"]').attributes('aria-busy')).toBe('true')
  })

  it('asks to jump to a clicked year', async () => {
    const wrapper = mountBar()

    await wrapper.get('[data-year="2024"]').trigger('click')

    expect(wrapper.emitted('jump')).toEqual([[2024]])
  })
})
