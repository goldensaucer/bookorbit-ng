import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { MagazineIssueGap, MagazineIssueGaps } from '@bookorbit/types'
import type { MagazineIssueGapsState } from '../../composables/useMagazineIssueGaps'
import MagazineIssueGapPanel from '../MagazineIssueGapPanel.vue'

function mountPanel(gaps: MagazineIssueGaps | null, state: MagazineIssueGapsState = 'loaded') {
  return mount(MagazineIssueGapPanel, { props: { gaps, state } })
}

function month(index: number): MagazineIssueGap {
  const label = `Month ${index}`
  return { year: 2000, count: 1, firstLabel: label, lastLabel: label }
}

describe('MagazineIssueGapPanel', () => {
  it('shows nothing until asked, then says what it is doing or why it has nothing', () => {
    expect(mountPanel(null, 'idle').find('[data-testid="magazine-issue-gaps"]').exists()).toBe(false)
    expect(mountPanel(null, 'loading').text()).toBe('Looking for gaps...')
    expect(mountPanel(null, 'failed').text()).toBe('The gaps could not be worked out. Try again later.')
    expect(mountPanel(null).text()).toBe('There are too few dated or numbered issues to work out any gaps.')
    expect(mountPanel({ count: 0, gaps: [] }).text()).toBe('No gaps between your first and latest issue.')
  })

  it('hedges its count and lists each stretch with its size', () => {
    const wrapper = mountPanel({ count: 169, gaps: [{ year: null, count: 168, firstLabel: 'Vol. 100', lastLabel: 'Vol. 267' }, month(1)] })

    expect(wrapper.text()).toContain('169 issues may be missing')
    expect(wrapper.text()).toContain('treat these as leads to check, not a definitive list')
    expect(wrapper.findAll('[data-testid="magazine-issue-gap-list"] li').map((item) => item.text())).toEqual([
      'Vol. 100 to Vol. 267 · 168',
      'Month 1',
    ])
  })

  it('shows the first stretches until asked for all, and counts the ones the server left out', async () => {
    const gaps = Array.from({ length: 15 }, (_, index) => month(index + 1))
    const wrapper = mountPanel({ count: 20, gaps })

    expect(wrapper.findAll('li')).toHaveLength(12)
    expect(wrapper.text()).toContain('and 5 more issues')

    await wrapper.get('[data-testid="magazine-issue-gaps-expand"]').trigger('click')
    expect(wrapper.findAll('li')).toHaveLength(15)
    expect(wrapper.get('[data-testid="magazine-issue-gaps-expand"]').text()).toBe('Show fewer')
  })
})
