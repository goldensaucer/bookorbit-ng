import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { SeriesNextBook } from '@bookorbit/types'
import NextIssueCard from '../NextIssueCard.vue'

vi.mock('@/features/book/composables/useCoverVersions', () => ({
  useCoverVersions: () => ({ coverUrl: (bookId: number) => `/covers/${bookId}` }),
}))

function mountCard(overrides: Partial<SeriesNextBook> = {}, options: { issue?: boolean; dismissible?: boolean } = {}) {
  const nextBook: SeriesNextBook = { bookId: 5, fileId: 9, format: 'cbz', title: 'Embers', seriesIndex: '93', ...overrides }
  return mount(NextIssueCard, { props: { nextBook, ...options } })
}

function label(wrapper: ReturnType<typeof mountCard>) {
  return wrapper.get('p.truncate').text()
}

describe('NextIssueCard', () => {
  it('keeps the bare number for a book without a unit', () => {
    expect(label(mountCard())).toBe('#93 Embers')
  })

  it('names the unit of the next book', () => {
    expect(label(mountCard({ seriesUnit: 'chapter' }))).toBe('Ch. 93 Embers')
    expect(label(mountCard({ seriesUnit: 'volume', seriesIndex: '2', title: 'Low Water' }))).toBe('Vol. 2 Low Water')
    expect(label(mountCard({ seriesUnit: 'issue', seriesIndex: '12', title: 'The Long Night' }))).toBe('#12 The Long Night')
  })

  it('drops the token when the title already says it', () => {
    const wrapper = mountCard({ seriesUnit: 'issue', seriesIndex: '12', title: 'Night Warden #12' })

    expect(label(wrapper)).toBe('Night Warden #12')
    expect(wrapper.get('button').attributes('aria-label')).toBe('Read next: Night Warden #12')
  })

  it('shows a magazine issue by its title, not its date sort key', () => {
    expect(label(mountCard({ seriesIndex: '1991.0300', seriesUnit: 'issue', title: 'Nintendo Power - March 1991', issueLabel: 'March 1991' }))).toBe(
      'Nintendo Power - March 1991',
    )
  })

  it('shows only the title without a position', () => {
    expect(label(mountCard({ seriesIndex: null, seriesUnit: 'chapter' }))).toBe('Embers')
  })

  it('says "Next issue" over an issue of a magazine or newspaper, and "Next in series" over any other book', () => {
    const undated = mountCard({ seriesIndex: null, format: 'pdf', title: 'The Daily Courier', issueLabel: null }, { issue: true })

    expect(undated.get('p').text()).toBe('Next issue')
    expect(mountCard().get('p').text()).toBe('Next in series')
  })

  it('wraps the title of an issue, whose date comes last, and cuts any other to one line', () => {
    const title = 'Nintendo Power - December 2011 Vol. 274'
    const issue = mountCard({ title, issueLabel: 'December 2011 Vol. 274' }, { issue: true }).findAll('p')[1]!

    expect(issue.text()).toBe(title)
    expect(issue.classes()).not.toContain('truncate')
    expect(mountCard().findAll('p')[1]!.classes()).toContain('truncate')
  })

  it('can be put away only where it lies over the page', async () => {
    expect(mountCard().findAll('button')).toHaveLength(1)

    const wrapper = mountCard({}, { dismissible: true })
    const dismiss = wrapper.findAll('button')[1]!
    expect(dismiss.attributes('aria-label')).toBe('Hide the next issue')
    await dismiss.trigger('click')

    expect(wrapper.emitted('dismiss')).toHaveLength(1)
    expect(wrapper.emitted('open')).toBeUndefined()
  })
})
