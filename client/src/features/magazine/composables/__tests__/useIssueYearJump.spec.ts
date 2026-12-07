import { effectScope, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IssueYearRun } from '@bookorbit/types'
import { useIssueYearJump } from '../useIssueYearJump'

const RUNS: IssueYearRun[] = [
  { year: 2026, start: 0, count: 2 },
  { year: null, start: 2, count: 1 },
  { year: 2025, start: 3, count: 12 },
  { year: 2024, start: 15, count: 30 },
]

const THREE_YEARS: [string, number][] = [
  ['2026', 150],
  ['2025', 600],
  ['2024', 2100],
]

function boxAt(element: HTMLElement, top: number) {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 40 } as DOMRect)
}

/** A scroller with one heading per year section, in order, each placed `top` pixels down the viewport. */
function makeScroller(tops: [year: string, top: number][]) {
  const scroller = document.createElement('div')
  boxAt(scroller, 0)
  for (const [year, top] of tops) {
    const section = document.createElement('section')
    section.dataset.issueYear = year
    boxAt(section, top)
    scroller.append(section)
  }
  const toolbar = document.createElement('div')
  vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100 } as DOMRect)
  scroller.scrollTo = vi.fn<(options?: ScrollToOptions) => void>() as HTMLElement['scrollTo']
  return { scroller, toolbar }
}

function setup(options: { enabled?: boolean; tops?: [string, number][]; loadThrough?: (index: number) => Promise<boolean> } = {}) {
  const { scroller, toolbar } = makeScroller(
    options.tops ?? [
      ['2026', 150],
      ['undated', 400],
      ['2025', 600],
    ],
  )
  const loadThrough = vi.fn<(index: number) => Promise<boolean>>(options.loadThrough ?? (async () => true))
  const scope = effectScope()
  const jump = scope.run(() =>
    useIssueYearJump({
      runs: ref(RUNS),
      enabled: () => options.enabled ?? true,
      scroller: ref(scroller),
      toolbar: ref(toolbar),
      loadThrough,
      loadedCount: () => 15,
    }),
  )!
  return { ...jump, scroller, loadThrough, scope }
}

describe('useIssueYearJump', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('offers the dated years only while the page shows issues by year', () => {
    expect(setup().years.value).toEqual([2026, 2025, 2024])
    expect(setup({ enabled: false }).years.value).toEqual([])
  })

  it("loads a screenful past a year's first issue, then scrolls its heading up under the toolbar", async () => {
    const { jumpToYear, jumpingYear, activeYear, loadThrough, scroller } = setup({ tops: THREE_YEARS })

    const jumping = jumpToYear(2024)
    expect(jumpingYear.value).toBe(2024)
    await jumping

    expect(loadThrough).toHaveBeenCalledWith(15 + 100)
    expect(scroller.scrollTo).toHaveBeenLastCalledWith({ top: 2100 - 108, behavior: 'auto' })
    expect(activeYear.value).toBe(2024)
    expect(jumpingYear.value).toBeNull()
  })

  it('lands the heading under the toolbar where it sticks once scrolled', async () => {
    const scroller = document.createElement('div')
    const heading = document.createElement('section')
    heading.dataset.issueYear = '2024'
    scroller.append(heading)
    const toolbar = document.createElement('div')
    let scrollTop = 0
    Object.defineProperty(scroller, 'scrollTop', { get: () => scrollTop })
    scroller.scrollTo = vi.fn<(options?: ScrollToOptions) => void>((options) => {
      scrollTop = options?.top ?? 0
    }) as HTMLElement['scrollTo']
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 800 } as DOMRect)
    vi.spyOn(heading, 'getBoundingClientRect').mockImplementation(() => ({ top: 3000 - scrollTop }) as DOMRect)
    // In the page flow below the series header until scrolled, then stuck to the top.
    vi.spyOn(toolbar, 'getBoundingClientRect').mockImplementation(() => ({ bottom: scrollTop > 0 ? 100 : 492 }) as DOMRect)
    const { jumpToYear } = effectScope().run(() =>
      useIssueYearJump({
        runs: ref(RUNS),
        enabled: () => true,
        scroller: ref(scroller),
        toolbar: ref(toolbar),
        loadThrough: async () => true,
        loadedCount: () => 45,
      }),
    )!

    await jumpToYear(2024)

    expect(heading.getBoundingClientRect().top).toBe(108)
  })

  it('stays put when the year could not be loaded', async () => {
    const { jumpToYear, scroller } = setup({ loadThrough: async () => false })

    await jumpToYear(2024)

    expect(scroller.scrollTo).not.toHaveBeenCalled()
  })

  it('keeps only the latest of two quick jumps', async () => {
    let releaseFirst!: (loaded: boolean) => void
    const loads = [new Promise<boolean>((resolve) => (releaseFirst = resolve)), Promise.resolve(true)]
    const { jumpToYear, scroller } = setup({ tops: THREE_YEARS, loadThrough: async () => loads.shift()! })

    const first = jumpToYear(2024)
    await jumpToYear(2025)
    releaseFirst(true)
    await first

    expect(scroller.scrollTo).toHaveBeenCalledTimes(2)
    expect(scroller.scrollTo).toHaveBeenLastCalledWith({ top: 600 - 108, behavior: 'auto' })
  })

  it('reads the year in view from the last heading at or above the toolbar', async () => {
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback))
    const runFrames = () => frames.splice(0).forEach((callback) => callback(0))
    const { activeYear, scroller } = setup({
      tops: [
        ['2026', -500],
        ['undated', 40],
        ['2025', 700],
      ],
    })
    await nextTick()
    runFrames()

    expect(activeYear.value).toBe(2026)

    boxAt(scroller.querySelector<HTMLElement>('[data-issue-year="2025"]')!, 90)
    scroller.dispatchEvent(new Event('scroll'))
    runFrames()

    expect(activeYear.value).toBe(2025)
  })
})
