import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { DiscoveryOverview, DiscoveryRunStatus } from '@bookorbit/types'
import DiscoverStatus from '../components/DiscoverStatus.vue'

const IDLE: DiscoveryRunStatus = { running: false, phase: null, done: 0, total: 0 }

function overview(patch: Partial<DiscoveryOverview> = {}): DiscoveryOverview {
  return {
    suggestions: [],
    seeds: { total: 10, used: 10, pending: 0, unmatched: 0 },
    lastRefreshedAt: '2026-12-01T10:00:00.000Z',
    lastOutcome: 'ok',
    run: IDLE,
    goodreadsEnabled: true,
    hardcover: 'connected',
    dismissedCount: 0,
    ...patch,
  }
}

function mountStatus(patch: Partial<DiscoveryOverview> = {}, run: DiscoveryRunStatus = IDLE) {
  return mount(DiscoverStatus, { props: { overview: overview(patch), run } })
}

describe('DiscoverStatus', () => {
  it('stays out of the way when everything is up to date', () => {
    const wrapper = mountStatus()

    expect(wrapper.find('[data-testid="discover-progress"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="discover-notice"]').exists()).toBe(false)
  })

  it('names the step of a run and how far through it is', () => {
    const wrapper = mountStatus({}, { running: true, phase: 'lookups', done: 5, total: 20 })

    const progress = wrapper.get('[data-testid="discover-progress"]')
    expect(progress.text()).toContain('Finding your finished books on Goodreads')
    expect(progress.text()).toContain('5 of 20')
    expect(progress.get('span.bg-primary').attributes('style')).toContain('width: 25%')
  })

  it('shows no count while shelves are read, which has no known length', () => {
    const wrapper = mountStatus({}, { running: true, phase: 'shelves', done: 0, total: 0 })

    expect(wrapper.text()).toContain('Reading your Hardcover shelves')
    expect(wrapper.text()).not.toContain(' of ')
  })

  it('does not mention Hardcover shelves to a reader who has not connected it', () => {
    const wrapper = mountStatus({ hardcover: 'not_connected' }, { running: true, phase: 'shelves', done: 0, total: 0 })

    expect(wrapper.text()).toContain('Starting')
    expect(wrapper.text()).not.toContain('Hardcover')
  })

  it('says a bot check cut the last refresh short', () => {
    const notice = mountStatus({ lastOutcome: 'blocked', seeds: { total: 10, used: 4, pending: 6, unmatched: 0 } }).get(
      '[data-testid="discover-notice"]',
    )

    expect(notice.attributes('role')).toBe('alert')
    expect(notice.text()).toContain('Goodreads stopped answering')
  })

  it('says the last refresh did not finish', () => {
    expect(mountStatus({ lastOutcome: 'failed' }).text()).toContain('The last refresh did not finish.')
  })

  it('counts finished books a refresh would still pick up', () => {
    const notice = mountStatus({ seeds: { total: 10, used: 7, pending: 3, unmatched: 0 } }).get('[data-testid="discover-notice"]')

    expect(notice.attributes('role')).toBe('status')
    expect(notice.text()).toBe('3 finished books have not been looked up yet. Refresh to include them.')
  })

  it('puts Goodreads being off ahead of everything else', () => {
    const wrapper = mountStatus({ goodreadsEnabled: false, lastOutcome: 'blocked', seeds: { total: 10, used: 0, pending: 10, unmatched: 0 } })

    expect(wrapper.text()).toContain('Goodreads is turned off')
    expect(wrapper.text()).not.toContain('stopped answering')
  })

  it('holds its notices back while a run is under way', () => {
    const wrapper = mountStatus({ lastOutcome: 'blocked' }, { running: true, phase: 'lists', done: 1, total: 4 })

    expect(wrapper.find('[data-testid="discover-notice"]').exists()).toBe(false)
  })
})
