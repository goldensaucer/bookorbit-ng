import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Ref } from 'vue'
import type { DiscoveryOverview, DiscoveryRunStatus, DiscoverySuggestion } from '@bookorbit/types'

type ToastOptions = { action: { label: string; onClick: () => void } }

const state = vi.hoisted(
  () =>
    ({
      open: vi.fn<() => Promise<void>>(),
      load: vi.fn<() => Promise<void>>(),
      refresh: vi.fn<() => Promise<boolean>>(),
      dismiss: vi.fn<(suggestion: DiscoverySuggestion) => Promise<boolean>>(),
      restore: vi.fn<(workId: string) => Promise<boolean>>(),
      restoreAll: vi.fn<() => Promise<boolean>>(),
      toast: Object.assign(vi.fn<(message: string, options?: ToastOptions) => void>(), { error: vi.fn<(message: string) => void>() }),
      canRequest: true,
    }) as {
      open: ReturnType<typeof vi.fn>
      load: ReturnType<typeof vi.fn>
      refresh: ReturnType<typeof vi.fn>
      dismiss: ReturnType<typeof vi.fn>
      restore: ReturnType<typeof vi.fn>
      restoreAll: ReturnType<typeof vi.fn>
      toast: ReturnType<typeof vi.fn> & { error: ReturnType<typeof vi.fn> }
      canRequest: boolean
      overview: Ref<DiscoveryOverview | null>
      loading: Ref<boolean>
      failed: Ref<boolean>
      run: Ref<DiscoveryRunStatus>
    },
)

vi.mock('vue-sonner', () => ({ toast: state.toast }))

vi.mock('@/features/auth/composables/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => state.canRequest }),
}))

vi.mock('@/features/book-requests/composables/useBookRequestVisibility', async () => {
  const { ref } = await import('vue')
  return { useBookRequestVisibility: () => ({ showBookRequests: ref(true) }) }
})

vi.mock('../composables/useDiscover', async () => {
  const { ref } = await import('vue')
  state.overview = ref(null)
  state.loading = ref(false)
  state.failed = ref(false)
  state.run = ref({ running: false, phase: null, done: 0, total: 0 })
  return {
    useDiscover: () => ({
      overview: state.overview,
      loading: state.loading,
      failed: state.failed,
      run: state.run,
      open: state.open,
      load: state.load,
      refresh: state.refresh,
      dismiss: state.dismiss,
      restore: state.restore,
      restoreAll: state.restoreAll,
    }),
  }
})

import DiscoverView from '../views/DiscoverView.vue'

const IDLE: DiscoveryRunStatus = { running: false, phase: null, done: 0, total: 0 }

function suggestion(workId: string, title: string, owned = false): DiscoverySuggestion {
  return {
    workId,
    goodreadsBookId: workId,
    title,
    author: 'Someone',
    coverUrl: null,
    rating: 4,
    ratingsCount: 900,
    pageCount: 250,
    description: null,
    becauseOf: [{ title: 'A finished book', bookId: null }],
    becauseOfCount: 1,
    libraryBook: owned ? { id: 5, readStatus: null } : null,
    onHardcoverWantToRead: false,
  }
}

function overview(patch: Partial<DiscoveryOverview> = {}): DiscoveryOverview {
  return {
    suggestions: [suggestion('1', 'First'), suggestion('2', 'Second', true)],
    seeds: { total: 12, used: 12, pending: 0, unmatched: 0 },
    lastRefreshedAt: new Date().toISOString(),
    lastOutcome: 'ok',
    run: IDLE,
    goodreadsEnabled: true,
    hardcover: 'not_connected',
    dismissedCount: 0,
    ...patch,
  }
}

const PageTitleRowStub = {
  template: '<header><slot name="facts" /><slot name="actions" /></header>',
}

function mountView() {
  return mount(DiscoverView, {
    global: { stubs: { RouterLink: RouterLinkStub, PageTitleRow: PageTitleRowStub } },
  })
}

function titles(wrapper: ReturnType<typeof mountView>) {
  return wrapper.findAll('[data-testid="discover-card"] h3').map((heading) => heading.text())
}

describe('DiscoverView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.overview.value = overview()
    state.failed.value = false
    state.run.value = IDLE
    state.canRequest = true
    state.open.mockResolvedValue(undefined)
    state.refresh.mockResolvedValue(true)
    state.dismiss.mockResolvedValue(true)
    state.restore.mockResolvedValue(true)
    state.restoreAll.mockResolvedValue(true)
  })

  it('opens on the suggestions, best first, and says what they are based on', () => {
    const wrapper = mountView()

    expect(state.open).toHaveBeenCalledTimes(1)
    expect(titles(wrapper)).toEqual(['First', 'Second'])
    expect(wrapper.text()).toContain('Based on 12 books you finished')
  })

  it('narrows to books the library does not have, or does', async () => {
    const wrapper = mountView()

    await wrapper.get('[data-testid="discover-filter-new"]').trigger('click')
    expect(titles(wrapper)).toEqual(['First'])
    expect(wrapper.get('[data-testid="discover-filter-new"]').attributes('aria-pressed')).toBe('true')

    await wrapper.get('[data-testid="discover-filter-owned"]').trigger('click')
    expect(titles(wrapper)).toEqual(['Second'])
  })

  it('says so when a filter leaves nothing', async () => {
    state.overview.value = overview({ suggestions: [suggestion('1', 'First')] })
    const wrapper = mountView()

    await wrapper.get('[data-testid="discover-filter-owned"]').trigger('click')

    expect(wrapper.get('[data-testid="discover-empty"]').text()).toContain('Nothing in this view')
  })

  it('explains where suggestions come from to a reader with no finished books, and points at Hardcover', () => {
    state.overview.value = overview({ suggestions: [], seeds: { total: 0, used: 0, pending: 0, unmatched: 0 }, lastRefreshedAt: null })
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="discover-empty"]').text()).toContain('Finish a book to get suggestions')
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'settings-hardcover' })
    expect(wrapper.get('[data-testid="discover-refresh"]').attributes('disabled')).toBeDefined()
  })

  it('does not point at Hardcover once it is connected', () => {
    state.overview.value = overview({ suggestions: [], seeds: { total: 0, used: 0, pending: 0, unmatched: 0 }, hardcover: 'connected' })
    const wrapper = mountView()

    expect(wrapper.findComponent(RouterLinkStub).exists()).toBe(false)
  })

  it('shows the run while a refresh is under way and holds the button', () => {
    state.overview.value = overview({ suggestions: [] })
    state.run.value = { running: true, phase: 'lists', done: 3, total: 12 }
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="discover-progress"]').text()).toContain('3 of 12')
    expect(wrapper.get('[data-testid="discover-empty"]').text()).toContain('Looking for suggestions')
    expect(wrapper.get('[data-testid="discover-refresh"]').attributes('disabled')).toBeDefined()
  })

  it('starts a refresh from the button and says so when it cannot', async () => {
    const wrapper = mountView()

    await wrapper.get('[data-testid="discover-refresh"]').trigger('click')
    await flushPromises()
    expect(state.refresh).toHaveBeenCalledTimes(1)
    expect(state.toast.error).not.toHaveBeenCalled()

    state.refresh.mockResolvedValue(false)
    await wrapper.get('[data-testid="discover-refresh"]').trigger('click')
    await flushPromises()
    expect(state.toast.error).toHaveBeenCalledWith('The refresh could not start. Try again in a moment.')
  })

  it('holds the refresh button and explains when Goodreads is turned off', () => {
    state.overview.value = overview({ goodreadsEnabled: false })
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="discover-refresh"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="discover-notice"]').text()).toContain('Goodreads is turned off')
  })

  it('dismisses a suggestion with a way to undo it', async () => {
    const wrapper = mountView()

    await wrapper.get('[data-testid="discover-dismiss"]').trigger('click')
    await flushPromises()

    expect(state.dismiss).toHaveBeenCalledWith(expect.objectContaining({ workId: '1' }))
    const [message, options] = state.toast.mock.calls[0] as [string, ToastOptions]
    expect(message).toBe('"First" will not be suggested again.')
    expect(options.action.label).toBe('Undo')

    options.action.onClick()
    await flushPromises()
    expect(state.restore).toHaveBeenCalledWith('1')
  })

  it('says so when a dismissal does not go through', async () => {
    state.dismiss.mockResolvedValue(false)
    const wrapper = mountView()

    await wrapper.get('[data-testid="discover-dismiss"]').trigger('click')
    await flushPromises()

    expect(state.toast).not.toHaveBeenCalled()
    expect(state.toast.error).toHaveBeenCalledWith('That suggestion could not be removed.')
  })

  it('counts hidden suggestions and brings them all back', async () => {
    state.overview.value = overview({ dismissedCount: 3 })
    const wrapper = mountView()

    const hidden = wrapper.get('[data-testid="discover-dismissed"]')
    expect(hidden.text()).toContain('3 suggestions hidden.')
    await hidden.get('button').trigger('click')

    expect(state.restoreAll).toHaveBeenCalledTimes(1)
  })

  it('says how many finished books Goodreads has no match for', () => {
    state.overview.value = overview({ seeds: { total: 12, used: 10, pending: 0, unmatched: 2 } })
    expect(mountView().get('[data-testid="discover-footnote"]').text()).toContain('2 of your finished books could not be found on Goodreads')

    state.overview.value = overview()
    expect(mountView().get('[data-testid="discover-footnote"]').text()).not.toContain('could not be found')
  })

  it('hides the request action from a reader who cannot request books', () => {
    state.canRequest = false
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="discover-request"]').exists()).toBe(false)
  })

  it('offers a retry when the suggestions cannot load', async () => {
    state.overview.value = null
    state.failed.value = true
    const wrapper = mountView()

    expect(wrapper.get('[role="alert"]').text()).toContain('Your suggestions could not load.')
    await wrapper.get('[role="alert"] button').trigger('click')

    expect(state.load).toHaveBeenCalledTimes(1)
  })
})
