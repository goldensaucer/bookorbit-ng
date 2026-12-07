import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { defineComponent, h, Transition } from 'vue'

import BookCarousel, { type CarouselBook } from './BookCarousel.vue'
import { clearCoverLoadCache } from '@/features/book/lib/cover-load-cache'
import { useDisplaySettings } from '@/composables/useDisplaySettings'

vi.mock('@/features/book/composables/useCoverVersions', () => ({
  useCoverVersions: () => ({
    coverUrl: (id: number, size: string) => `/api/covers/${id}/${size}`,
  }),
}))

vi.mock('@/features/book/components/BookCoverPlaceholder.vue', () => ({
  default: defineComponent({
    name: 'BookCoverPlaceholder',
    props: ['title', 'authorLine', 'isAudio', 'seed'],
    setup(props) {
      return () =>
        h(
          'div',
          {
            'data-testid': 'placeholder',
            'data-title': props.title,
            'data-author': props.authorLine,
            'data-is-audio': props.isAudio === true ? 'true' : 'false',
          },
          [],
        )
    },
  }),
}))

vi.mock('@/features/book/lib/book-cover', () => ({
  bookCoverStyle: (seed: string) => ({ background: `linear-gradient(${seed})`, color: 'oklch(90% 0.05 200)' }),
}))

function makeBook(overrides: Partial<CarouselBook> = {}): CarouselBook {
  return {
    id: 1,
    title: 'Dune',
    coverAspectRatio: '2/3',
    hasCover: true,
    authors: ['Frank Herbert'],
    seriesIndex: null,
    isAudiobook: false,
    ...overrides,
  }
}

function mountCarousel(
  books: CarouselBook[],
  options: { loading?: boolean; showSeriesIndex?: boolean; currentBookId?: number | null; showHeader?: boolean } = {},
) {
  return mount(BookCarousel, {
    props: {
      books,
      loading: options.loading ?? false,
      showSeriesIndex: options.showSeriesIndex ?? false,
      currentBookId: options.currentBookId ?? null,
      showHeader: options.showHeader ?? true,
    },
    global: {
      stubs: { ChevronLeft: true, ChevronRight: true, RouterLink: RouterLinkStub },
    },
  })
}

async function triggerCoverLoad(wrapper: ReturnType<typeof mountCarousel>, bookId: number, naturalWidth: number, naturalHeight: number) {
  const image = wrapper.find(`[data-book-id="${bookId}"] img`)
  if (!image.exists()) {
    throw new Error(`Expected cover image for book ${bookId}`)
  }
  Object.defineProperty(image.element, 'naturalWidth', { value: naturalWidth, configurable: true })
  Object.defineProperty(image.element, 'naturalHeight', { value: naturalHeight, configurable: true })
  await image.trigger('load')
}

const { bookSpineOverlay } = useDisplaySettings()

describe('BookCarousel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearCoverLoadCache()
    bookSpineOverlay.value = 'off'
  })

  afterEach(() => {
    bookSpineOverlay.value = 'off'
  })

  it('renders nothing when not loading and books array is empty', () => {
    const wrapper = mountCarousel([])
    expect(wrapper.find('[data-book-id]').exists()).toBe(false)
  })

  it('renders loading skeletons when loading is true', () => {
    const wrapper = mountCarousel([], { loading: true })
    const skeletons = wrapper.findAll('.animate-shimmer')
    expect(skeletons.length).toBe(10)
  })

  it('uses portrait ratio for loading skeletons', () => {
    const wrapper = mountCarousel([], { loading: true })
    const skeleton = wrapper.find('.animate-shimmer')
    expect(skeleton.attributes('style')).toContain('aspect-ratio: 2 / 3')
  })

  it('uses portrait ratio for rendered cards', () => {
    const wrapper = mountCarousel([makeBook()])
    const cover = wrapper.find('.book-cover-surface')
    expect(cover.attributes('style')).toContain('aspect-ratio: 2 / 3')
  })

  it('keeps audiobook cards portrait when configured portrait', () => {
    const wrapper = mountCarousel([makeBook({ isAudiobook: true, coverAspectRatio: '2/3' })])
    const cover = wrapper.find('.book-cover-surface')
    expect(cover.attributes('style')).toContain('aspect-ratio: 2 / 3')
  })

  it('uses square ratio for ebook cards when configured square', () => {
    const wrapper = mountCarousel([makeBook({ isAudiobook: false, coverAspectRatio: '1/1' })])
    const cover = wrapper.find('.book-cover-surface')
    expect(cover.attributes('style')).toContain('aspect-ratio: 1 / 1')
  })

  it('renders square slots wider than portrait slots regardless of media type', () => {
    const wrapper = mountCarousel([
      makeBook({ id: 1, isAudiobook: true, coverAspectRatio: '2/3' }),
      makeBook({ id: 2, isAudiobook: false, coverAspectRatio: '1/1' }),
    ])
    const portraitCard = wrapper.find('[data-book-id="1"]')
    const squareCard = wrapper.find('[data-book-id="2"]')
    expect(portraitCard.classes()).toContain('w-30')
    expect(squareCard.classes()).toContain('w-38')
  })

  it('renders an img when book.hasCover is true', () => {
    const book = makeBook({ hasCover: true })
    const wrapper = mountCarousel([book])
    expect(wrapper.find('img').exists()).toBe(true)
  })

  it('renders BookCoverPlaceholder when book.hasCover is false', () => {
    const book = makeBook({ hasCover: false, title: 'Unknown', authors: [] })
    const wrapper = mountCarousel([book])
    expect(wrapper.find('[data-testid="placeholder"]').exists()).toBe(true)
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('passes title to BookCoverPlaceholder', () => {
    const book = makeBook({ hasCover: false, title: 'Foundation', authors: [] })
    const wrapper = mountCarousel([book])
    const placeholder = wrapper.find('[data-testid="placeholder"]')
    expect(placeholder.attributes('data-title')).toBe('Foundation')
  })

  it('passes joined authors as authorLine to BookCoverPlaceholder', () => {
    const book = makeBook({ hasCover: false, authors: ['Isaac Asimov', 'Robert Heinlein'] })
    const wrapper = mountCarousel([book])
    const placeholder = wrapper.find('[data-testid="placeholder"]')
    expect(placeholder.attributes('data-author')).toBe('Isaac Asimov, Robert Heinlein')
  })

  it('passes null authorLine to BookCoverPlaceholder when authors array is empty', () => {
    const book = makeBook({ hasCover: false, authors: [] })
    const wrapper = mountCarousel([book])
    const placeholder = wrapper.find('[data-testid="placeholder"]')
    expect(placeholder.attributes('data-author')).toBeUndefined()
  })

  it('passes audiobook flag to BookCoverPlaceholder when recommendation is audiobook', () => {
    const wrapper = mountCarousel([makeBook({ hasCover: false, isAudiobook: true })])
    const placeholder = wrapper.find('[data-testid="placeholder"]')
    expect(placeholder.attributes('data-is-audio')).toBe('true')
  })

  it('defaults placeholder mode to non-audiobook when recommendation audiobook flag is missing', () => {
    const wrapper = mountCarousel([makeBook({ hasCover: false, isAudiobook: undefined })])
    const placeholder = wrapper.find('[data-testid="placeholder"]')
    expect(placeholder.attributes('data-is-audio')).toBe('false')
  })

  it('renders the correct cover image src when hasCover is true', () => {
    const book = makeBook({ id: 42, hasCover: true })
    const wrapper = mountCarousel([book])
    expect(wrapper.find('img').attributes('src')).toBe('/api/covers/42/thumbnail')
  })

  it('retries loading cover images for the same book id after a refresh', async () => {
    const wrapper = mountCarousel([makeBook({ id: 42, hasCover: true })])
    const image = wrapper.find('[data-book-id="42"] img')
    await image.trigger('error')
    expect(wrapper.find('[data-testid="placeholder"]').exists()).toBe(true)

    await wrapper.setProps({ books: [makeBook({ id: 42, hasCover: true, title: 'Retried' })] })
    expect(wrapper.find('[data-book-id="42"] img').exists()).toBe(true)
  })

  it('renders centered cover with blurred backdrop after non-audiobook cover image loads', async () => {
    const wrapper = mountCarousel([makeBook({ id: 42, hasCover: true, isAudiobook: false })])
    await triggerCoverLoad(wrapper, 42, 1000, 1000)

    const card = wrapper.find('[data-book-id="42"]')
    const images = card.findAll('img')
    expect(images).toHaveLength(2)
    const backdrop = images.at(0)
    const cover = images.at(1)
    expect(backdrop?.classes()).toContain('blur-md')
    expect(backdrop?.classes()).toContain('object-cover')
    expect(cover?.classes()).toContain('object-contain')
  })

  it('renders audiobook covers as square without blurred backdrop', async () => {
    const wrapper = mountCarousel([makeBook({ id: 42, hasCover: true, isAudiobook: true })])
    await triggerCoverLoad(wrapper, 42, 1000, 1000)

    const card = wrapper.find('[data-book-id="42"]')
    const images = card.findAll('img')
    expect(images).toHaveLength(1)
    expect(images[0]?.classes()).toContain('object-cover')
    expect(images[0]?.classes()).not.toContain('object-contain')
    expect(images[0]?.classes()).not.toContain('blur-md')
  })

  it('applies global spine overlay mode to non-audiobook recommendation covers', () => {
    bookSpineOverlay.value = 'strong'
    const wrapper = mountCarousel([makeBook({ hasCover: true, isAudiobook: false })])
    const cover = wrapper.find('.book-cover-surface')
    expect(cover.attributes('data-cover-spine')).toBe('strong')
  })

  it('forces spine overlay off for audiobook recommendation covers', () => {
    bookSpineOverlay.value = 'strong'
    const wrapper = mountCarousel([makeBook({ hasCover: true, isAudiobook: true })])
    const cover = wrapper.find('.book-cover-surface')
    expect(cover.attributes('data-cover-spine')).toBe('off')
  })

  it('defaults to global spine mode when recommendation audiobook flag is missing', () => {
    bookSpineOverlay.value = 'strong'
    const wrapper = mountCarousel([makeBook({ hasCover: true, isAudiobook: undefined })])
    const cover = wrapper.find('.book-cover-surface')
    expect(cover.attributes('data-cover-spine')).toBe('strong')
  })

  it('renders fitted spine layer only for non-audiobook covers with loaded artwork', async () => {
    bookSpineOverlay.value = 'strong'
    const wrapper = mountCarousel([
      makeBook({ id: 1, hasCover: true, isAudiobook: false }),
      makeBook({ id: 2, hasCover: true, isAudiobook: true }),
      makeBook({ id: 3, hasCover: false, isAudiobook: false }),
    ])
    await triggerCoverLoad(wrapper, 1, 600, 900)
    await triggerCoverLoad(wrapper, 2, 900, 900)
    expect(wrapper.findAll('.book-cover-spine-layer')).toHaveLength(1)
  })

  it('shows series index badge when showSeriesIndex is true and seriesIndex is set', () => {
    const book = makeBook({ seriesIndex: '3' })
    const wrapper = mountCarousel([book], { showSeriesIndex: true })
    expect(wrapper.text()).toContain('#3')
  })

  it('does not show series index badge when showSeriesIndex is false', () => {
    const book = makeBook({ seriesIndex: '3' })
    const wrapper = mountCarousel([book], { showSeriesIndex: false })
    expect(wrapper.text()).not.toContain('#3')
  })

  it('does not show series index badge when seriesIndex is null', () => {
    const book = makeBook({ seriesIndex: null })
    const wrapper = mountCarousel([book], { showSeriesIndex: true })
    expect(wrapper.text()).not.toContain('#')
  })

  it('renders multiple books', () => {
    const books = [makeBook({ id: 1, hasCover: true }), makeBook({ id: 2, hasCover: false }), makeBook({ id: 3, hasCover: true })]
    const wrapper = mountCarousel(books)
    expect(wrapper.findAll('[data-book-id]').length).toBe(3)
    expect(wrapper.findAll('img').length).toBe(2)
    expect(wrapper.findAll('[data-testid="placeholder"]').length).toBe(1)
  })

  it('uses book id as seed when title is null', () => {
    const book = makeBook({ hasCover: false, title: null, id: 99 })
    const wrapper = mountCarousel([book])
    const placeholder = wrapper.find('[data-testid="placeholder"]')
    expect(placeholder.exists()).toBe(true)
  })

  it('applies data-book-id attribute for scroll-into-view behaviour', () => {
    const book = makeBook({ id: 77 })
    const wrapper = mountCarousel([book])
    expect(wrapper.find('[data-book-id="77"]').exists()).toBe(true)
  })

  it('links each card to its book detail page', () => {
    const wrapper = mountCarousel([makeBook({ id: 77 })])
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'book-detail', params: { bookId: 77 } })
  })

  it('scrolls carousel left and right from header controls', async () => {
    const wrapper = mountCarousel([makeBook({ id: 1 }), makeBook({ id: 2 })])
    const scrollContainer = wrapper.find('.flex.gap-6.overflow-x-auto.pb-2')
    const scrollBy = vi.fn<(options: ScrollToOptions) => void>()
    Object.defineProperty(scrollContainer.element, 'scrollBy', { value: scrollBy, configurable: true })

    const buttons = wrapper.findAll('button')
    await buttons[0]?.trigger('click')
    await buttons[1]?.trigger('click')

    expect(scrollBy).toHaveBeenNthCalledWith(1, { left: -240, behavior: 'smooth' })
    expect(scrollBy).toHaveBeenNthCalledWith(2, { left: 240, behavior: 'smooth' })
  })

  describe('the current book', () => {
    const stubbed = ['offsetLeft', 'offsetWidth', 'clientWidth', 'scrollLeft', 'scrollIntoView'] as const
    const saved = stubbed.map((key) => [key, Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)] as const)
    const scrolls: Array<{ element: HTMLElement; left: number }> = []

    beforeEach(() => {
      // jsdom lays nothing out: each card sits 100px right of the last and is 80px wide, in a 300px shelf.
      Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
        configurable: true,
        get(this: HTMLElement) {
          return Number(this.dataset.bookId ?? 0) * 100
        },
      })
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 80 })
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 })
      scrolls.length = 0
      Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
        configurable: true,
        get: () => 0,
        set(this: HTMLElement, left: number) {
          scrolls.push({ element: this, left })
        },
      })
    })

    afterEach(() => {
      for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, key, descriptor)
        else Reflect.deleteProperty(HTMLElement.prototype, key)
      }
    })

    it('opens the shelf with the current book centred, without scrolling the page', async () => {
      const scrollIntoView = vi.fn<(options?: ScrollIntoViewOptions) => void>()
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: scrollIntoView, configurable: true })

      const wrapper = mountCarousel([makeBook({ id: 9 }), makeBook({ id: 10 }), makeBook({ id: 11 })], { currentBookId: 10 })
      await flushPromises()

      expect(scrolls).toEqual([{ element: wrapper.find('.overflow-x-auto').element, left: 1000 - (300 - 80) / 2 }])
      expect(scrollIntoView).not.toHaveBeenCalled()
    })

    it('centres the current book when a tab swap mounts the shelf', async () => {
      // DiscoverRow swaps its shelves in an out-in Transition, which mounts the new one outside Vue's render flush.
      const books = [makeBook({ id: 9 }), makeBook({ id: 10 }), makeBook({ id: 11 })]
      const Host = defineComponent({
        props: { open: { type: Boolean, required: true } },
        setup(props) {
          return () =>
            h(Transition, { mode: 'out-in' }, () =>
              props.open ? h(BookCarousel, { key: 'shelf', books, loading: false, currentBookId: 10 }) : h('div', { key: 'placeholder' }),
            )
        },
      })
      const wrapper = mount(Host, {
        props: { open: false },
        global: { stubs: { transition: false, ChevronLeft: true, ChevronRight: true, RouterLink: RouterLinkStub } },
      })

      await wrapper.setProps({ open: true })
      await vi.waitFor(() => expect(wrapper.find('.overflow-x-auto').exists()).toBe(true))
      await flushPromises()

      expect(scrolls).toEqual([{ element: wrapper.find('.overflow-x-auto').element, left: 1000 - (300 - 80) / 2 }])
    })

    it('centres the current book once the shelf finishes loading', async () => {
      const wrapper = mountCarousel([], { loading: true, currentBookId: 10 })
      await flushPromises()
      await wrapper.setProps({ books: [makeBook({ id: 9 }), makeBook({ id: 10 })], loading: false })
      await flushPromises()

      expect(scrolls).toEqual([{ element: wrapper.find('.overflow-x-auto').element, left: 1000 - (300 - 80) / 2 }])
    })

    it('leaves the shelf at its start when the current book is not on it', async () => {
      mountCarousel([makeBook({ id: 9 }), makeBook({ id: 11 })], { currentBookId: 10 })
      await flushPromises()

      expect(scrolls).toEqual([])
    })

    it('marks the current book under its cover', () => {
      const wrapper = mountCarousel([makeBook({ id: 9 }), makeBook({ id: 10 })], { currentBookId: 10 })

      expect(wrapper.find('[data-book-id="9"] [data-testid="current-book-marker"]').exists()).toBe(false)
      expect(wrapper.find('[data-book-id="10"] [data-testid="current-book-marker"]').exists()).toBe(true)
    })
  })
})
