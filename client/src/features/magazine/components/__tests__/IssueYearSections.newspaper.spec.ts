import { describe, expect, it } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import type { BookCard, MagazineIssueKind } from '@bookorbit/types'
import VirtualBookGrid from '@/features/book/components/VirtualBookGrid.vue'
import IssueYearSections from '../IssueYearSections.vue'

function issue(id: number, kind: MagazineIssueKind, issueEdition?: string): BookCard {
  return {
    id,
    publishedYear: null,
    magazineIssue: {
      issueDate: '2025-11-08',
      precision: 'day',
      issueNumber: null,
      issueVolume: null,
      kind,
      label: '8 November 2025',
      source: 'path',
      ...(issueEdition ? { issueEdition } : {}),
    },
  } as BookCard
}

describe("IssueYearSections for one day's newspaper files", () => {
  it("keeps a supplement with an edition beside its day's paper, and still sets a special without one apart", () => {
    const books = [issue(1, 'regular'), issue(2, 'regular', 'Evening'), issue(3, 'supplement', 'Sport'), issue(4, 'special')]

    const wrapper = shallowMount(IssueYearSections, { props: { books, coverSize: 140, gridGap: 12 } })

    const grids = wrapper.findAllComponents(VirtualBookGrid).map((grid) => (grid.props('books') as BookCard[]).map((book) => book.id))
    expect(grids).toEqual([[1, 2, 3], [4]])
    expect(wrapper.get('[data-testid="issue-year-count"]').text()).toBe('4 issues')
  })
})
