import { describe, expect, it } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import type { BookCard, MagazineIssueGap, MagazineIssueKind } from '@bookorbit/types'
import VirtualBookGrid from '@/features/book/components/VirtualBookGrid.vue'
import IssueYearSections from '../IssueYearSections.vue'

function issue(id: number, issueDate: string, kind: MagazineIssueKind = 'regular'): BookCard {
  return {
    id,
    publishedYear: null,
    magazineIssue: { issueDate, precision: 'month', issueNumber: null, issueVolume: null, kind, label: issueDate, source: 'path' },
  } as BookCard
}

function mountSections(books: BookCard[], gaps: MagazineIssueGap[] | null = null) {
  return shallowMount(IssueYearSections, { props: { books, coverSize: 140, gridGap: 12, gaps } })
}

/** Each grid's year and the issues it holds, in page order. */
function grids(wrapper: ReturnType<typeof mountSections>) {
  return wrapper
    .findAllComponents(VirtualBookGrid)
    .map((grid) => [
      grid.element.closest('[data-testid="issue-year-section"]')?.getAttribute('data-issue-year'),
      (grid.props('books') as BookCard[]).map((book) => book.id),
    ])
}

describe('IssueYearSections', () => {
  it('gives specials, annuals and the like their own row in each year', () => {
    const wrapper = mountSections([
      issue(1, '1998-02-01'),
      issue(2, '1998-01-01', 'annual'),
      issue(3, '1998-01-01'),
      issue(4, '1997-12-01', 'special'),
    ])
    const [year1998, year1997] = wrapper.findAll('[data-testid="issue-year-section"]')

    expect(grids(wrapper)).toEqual([
      ['1998', [1, 3]],
      ['1998', [2]],
      ['1997', [4]],
    ])
    expect(year1998!.get('[data-testid="issue-year-extras"]').text()).toContain('Specials and extras')
    expect(year1998!.get('[data-testid="issue-year-count"]').text()).toBe('3 issues')
    expect(year1997!.get('[data-testid="issue-year-extras"]').text()).toContain('Specials and extras')
  })

  it('notes the issues each year may be missing, naming them on hover', () => {
    const gaps: MagazineIssueGap[] = [
      { year: 1998, count: 1, firstLabel: 'March 1998', lastLabel: 'March 1998' },
      { year: 1998, count: 2, firstLabel: 'May 1998', lastLabel: 'June 1998' },
      { year: null, count: 3, firstLabel: '#4', lastLabel: '#6' },
    ]
    const wrapper = mountSections([issue(1, '1998-07-01'), issue(2, '1998-01-01'), issue(3, '1997-12-01')], gaps)
    const [year1998, year1997] = wrapper.findAll('[data-testid="issue-year-section"]')
    const missing = year1998!.get('[data-testid="issue-year-missing"]')

    expect(missing.text()).toBe('3 possibly missing')
    expect(missing.attributes('title')).toBe('March 1998, May 1998 to June 1998')
    expect(year1997!.find('[data-testid="issue-year-missing"]').exists()).toBe(false)
    expect(year1997!.find('[data-testid="issue-year-extras"]').exists()).toBe(false)
  })
})
