import { mount, RouterLinkStub } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { DiscoveryBook } from '@bookorbit/types'
import DiscoverCoverCard from '../components/DiscoverCoverCard.vue'

function book(patch: Partial<DiscoveryBook> = {}): DiscoveryBook {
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
    ...patch,
  }
}

function mountCard(patch: Partial<DiscoveryBook> = {}, canRequest = false) {
  return mount(DiscoverCoverCard, {
    props: { book: book(patch), canRequest },
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
}

describe('DiscoverCoverCard', () => {
  it('shows the cover, title, author and rating, and opens the book on Goodreads in a new tab', () => {
    const wrapper = mountCard()

    const link = wrapper.get('a')
    expect(link.attributes()).toMatchObject({
      href: 'https://www.goodreads.com/book/show/123',
      target: '_blank',
      rel: 'noopener noreferrer',
      'aria-label': 'Piranesi on Goodreads',
    })
    expect(link.get('img').attributes()).toMatchObject({ src: 'https://covers.test/piranesi.jpg', referrerpolicy: 'no-referrer', alt: '' })
    expect(wrapper.text()).toContain('Piranesi')
    expect(wrapper.text()).toContain('Susanna Clarke')
    expect(wrapper.text()).toContain('4.20')
  })

  it('names the book on the cover when it has no picture, or the picture fails', async () => {
    const without = mountCard({ coverUrl: null })
    expect(without.find('img').exists()).toBe(false)
    expect(without.get('a').text()).toBe('Piranesi')

    const broken = mountCard()
    await broken.get('img').trigger('error')
    expect(broken.find('img').exists()).toBe(false)
    expect(broken.get('a').text()).toBe('Piranesi')
  })

  it('tries the picture again when the card is given another book', async () => {
    const wrapper = mountCard()
    await wrapper.get('img').trigger('error')

    await wrapper.setProps({ book: book({ workId: '901', title: 'Circe', coverUrl: 'https://covers.test/circe.jpg' }) })

    expect(wrapper.get('img').attributes('src')).toBe('https://covers.test/circe.jpg')
  })

  it('leaves out the author and rating a book does not have', () => {
    const wrapper = mountCard({ author: null, rating: null })

    expect(wrapper.findAll('p')).toHaveLength(1)
  })

  it('offers a request that opens the search on the book, only to a reader who may ask for one', () => {
    expect(mountCard().findComponent(RouterLinkStub).exists()).toBe(false)

    const wrapper = mountCard({}, true)

    expect(wrapper.getComponent(RouterLinkStub).props('to')).toEqual({
      name: 'book-requests',
      query: { tab: 'search', title: 'Piranesi', author: 'Susanna Clarke' },
    })
    expect(wrapper.get('[data-testid="discover-cover-request"]').text()).toBe('Request')
  })
})
