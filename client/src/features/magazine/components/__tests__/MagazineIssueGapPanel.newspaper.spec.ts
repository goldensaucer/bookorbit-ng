import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import MagazineIssueGapPanel from '../MagazineIssueGapPanel.vue'

const gaps = { count: 1, gaps: [{ year: 2025, count: 1, firstLabel: '12 February 2025', lastLabel: '12 February 2025' }] }

describe('MagazineIssueGapPanel for a newspaper', () => {
  it('says its gaps come from the weekdays the paper appears on, where a magazine reads numbers and dates', () => {
    const paper = mount(MagazineIssueGapPanel, { props: { gaps, state: 'loaded', newspaper: true } })
    const magazine = mount(MagazineIssueGapPanel, { props: { gaps, state: 'loaded' } })

    expect(paper.text()).toContain('1 issue may be missing')
    expect(paper.text()).toContain('Worked out from the weekdays this paper appears on around each gap.')
    expect(paper.text()).toContain('12 February 2025')
    expect(magazine.text()).toContain('Worked out from the numbers and dates of the issues you have.')
    expect(magazine.text()).not.toContain('weekdays')
  })
})
