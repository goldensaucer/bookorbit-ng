import { mount, RouterLinkStub } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { DiscoverySuggestion } from '@bookorbit/types'
import DiscoverSuggestionCard from '../components/DiscoverSuggestionCard.vue'

function suggestion(patch: Partial<DiscoverySuggestion> = {}): DiscoverySuggestion {
  return {
    workId: '900',
    goodreadsBookId: '123',
    title: 'Piranesi',
    author: 'Susanna Clarke',
    coverUrl: 'https://covers.test/piranesi.jpg',
    rating: 4.2,
    ratingsCount: 1_250_000,
    pageCount: 272,
    description: 'A house with endless halls.',
    becauseOf: [
      { title: 'Jonathan Strange & Mr Norrell', bookId: 7 },
      { title: 'The Starless Sea', bookId: null },
    ],
    becauseOfCount: 2,
    libraryBook: null,
    onHardcoverWantToRead: false,
    ...patch,
  }
}

function mountCard(patch: Partial<DiscoverySuggestion> = {}, canRequest = true) {
  return mount(DiscoverSuggestionCard, {
    props: { suggestion: suggestion(patch), canRequest },
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
}

function linkTargets(wrapper: ReturnType<typeof mountCard>) {
  return wrapper.findAllComponents(RouterLinkStub).map((link) => link.props('to'))
}

describe('DiscoverSuggestionCard', () => {
  it('shows the book with its rating, size and why it is suggested', () => {
    const wrapper = mountCard()

    expect(wrapper.get('h3').text()).toBe('Piranesi')
    expect(wrapper.text()).toContain('Susanna Clarke')
    expect(wrapper.text()).toContain('4.20')
    expect(wrapper.text()).toContain('1.3M ratings')
    expect(wrapper.text()).toContain('272 pages')
    expect(wrapper.get('[data-testid="discover-because"]').text().replace(/\s+/g, ' ')).toBe(
      'Because you read Jonathan Strange & Mr Norrell and The Starless Sea',
    )
  })

  it('links a finished book that is still in the library and leaves the others as text', () => {
    const wrapper = mountCard()

    expect(linkTargets(wrapper)).toContainEqual({ name: 'book-detail', params: { bookId: 7 } })
    expect(wrapper.findAllComponents(RouterLinkStub).some((link) => link.text() === 'The Starless Sea')).toBe(false)
  })

  it('counts the finished books it has no room to name', () => {
    const wrapper = mountCard({ becauseOfCount: 6 })

    expect(wrapper.get('[data-testid="discover-because"]').text().replace(/\s+/g, ' ')).toBe(
      'Because you read Jonathan Strange & Mr Norrell, The Starless Sea, and 4 more',
    )
  })

  it('offers a request that opens the search on the book, and links out to Goodreads and Hardcover', () => {
    const wrapper = mountCard()

    expect(linkTargets(wrapper)).toContainEqual({
      name: 'book-requests',
      query: { tab: 'search', title: 'Piranesi', author: 'Susanna Clarke' },
    })
    const hrefs = wrapper.findAll('a[target="_blank"]').map((link) => link.attributes('href'))
    expect(hrefs).toContain('https://www.goodreads.com/book/show/123')
    expect(hrefs).toContain('https://hardcover.app/search?q=Piranesi%20Susanna%20Clarke')
    expect(wrapper.findAll('a[target="_blank"]').every((link) => link.attributes('rel') === 'noopener noreferrer')).toBe(true)
  })

  it('offers no request to a reader who cannot make one', () => {
    const wrapper = mountCard({}, false)

    expect(wrapper.find('[data-testid="discover-request"]').exists()).toBe(false)
  })

  it('opens the library copy instead of requesting a book that is already owned', () => {
    const wrapper = mountCard({ libraryBook: { id: 55, readStatus: null } })

    expect(wrapper.get('[data-testid="discover-owned"]').text()).toBe('In your library')
    expect(wrapper.find('[data-testid="discover-request"]').exists()).toBe(false)
    expect(linkTargets(wrapper).filter((to) => JSON.stringify(to) === JSON.stringify({ name: 'book-detail', params: { bookId: 55 } }))).toHaveLength(
      2,
    )
  })

  it('marks a book already on the Hardcover want-to-read list', () => {
    expect(mountCard({ onHardcoverWantToRead: true }).text()).toContain('On your Hardcover want-to-read list')
    expect(mountCard().text()).not.toContain('On your Hardcover want-to-read list')
  })

  it('falls back to the title when there is no cover or it fails to load', async () => {
    const bare = mountCard({ coverUrl: null })
    expect(bare.find('img').exists()).toBe(false)

    const wrapper = mountCard()
    expect(wrapper.get('img').attributes('referrerpolicy')).toBe('no-referrer')
    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('leaves out what Goodreads does not say', () => {
    const wrapper = mountCard({ rating: null, ratingsCount: null, pageCount: null, description: null, author: null })

    expect(wrapper.text()).not.toContain('ratings')
    expect(wrapper.text()).not.toContain('pages')
  })

  it('emits the suggestion when dismissed', async () => {
    const wrapper = mountCard()

    await wrapper.get('[data-testid="discover-dismiss"]').trigger('click')

    expect(wrapper.emitted('dismiss')?.[0]).toEqual([suggestion()])
  })
})
