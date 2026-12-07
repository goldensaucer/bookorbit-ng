import { computed, nextTick, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { IssueYearRun } from '@bookorbit/types'
import { issueJumpYears } from '../lib/issue-years'

/** Space left between the sticky toolbar and a year heading scrolled up to it. */
const HEADING_GAP_PX = 8
/** Issues loaded past a year's first one, so there is a screenful below its heading to scroll it up by. */
const JUMP_LOOKAHEAD = 100

type IssueYearJumpOptions = {
  runs: Ref<IssueYearRun[] | null>
  /** False while the page does not show issues by year, such as in another sort. */
  enabled: () => boolean
  /** The element that scrolls the year sections. */
  scroller: Ref<HTMLElement | null>
  /** The sticky toolbar a jumped-to heading lands under. */
  toolbar: Ref<HTMLElement | null>
  /** Loads every issue through `index`, or through the last one; resolves whether any of that is loaded. */
  loadThrough: (index: number) => Promise<boolean>
  /** Loaded issue count, so the active year is read again as sections arrive. */
  loadedCount: () => number
}

/** The magazine page's year bar: which years it offers, the year in view, and jumping to one. */
export function useIssueYearJump(options: IssueYearJumpOptions) {
  const years = computed(() => (options.enabled() ? issueJumpYears(options.runs.value) : []))
  const activeYear = ref<number | null>(null)
  const jumpingYear = ref<number | null>(null)
  let jumpToken = 0
  let frame = 0

  function headingLine(scroller: HTMLElement): number {
    const toolbar = options.toolbar.value
    return (toolbar ? toolbar.getBoundingClientRect().bottom : scroller.getBoundingClientRect().top) + HEADING_GAP_PX
  }

  function updateActiveYear() {
    frame = 0
    const scroller = options.scroller.value
    if (!scroller || years.value.length === 0) {
      activeYear.value = null
      return
    }
    const line = headingLine(scroller) + 1
    let active: number | null = null
    for (const section of scroller.querySelectorAll<HTMLElement>('[data-issue-year]')) {
      const year = Number(section.dataset.issueYear)
      if (section.getBoundingClientRect().top > line) {
        if (active === null && Number.isFinite(year)) active = year
        break
      }
      if (Number.isFinite(year)) active = year
    }
    activeYear.value = active
  }

  function scheduleUpdate() {
    if (frame) return
    frame = requestAnimationFrame(updateActiveYear)
  }

  watch(
    options.scroller,
    (scroller, previous) => {
      previous?.removeEventListener('scroll', scheduleUpdate)
      scroller?.addEventListener('scroll', scheduleUpdate, { passive: true })
    },
    { immediate: true },
  )
  watch([years, options.loadedCount], scheduleUpdate, { flush: 'post', immediate: true })

  onScopeDispose(() => {
    options.scroller.value?.removeEventListener('scroll', scheduleUpdate)
    if (frame) cancelAnimationFrame(frame)
  })

  async function jumpToYear(year: number): Promise<void> {
    const run = options.runs.value?.find((candidate) => candidate.year === year)
    if (!run) return
    const token = ++jumpToken
    jumpingYear.value = year
    try {
      const loaded = await options.loadThrough(run.start + JUMP_LOOKAHEAD)
      if (!loaded || token !== jumpToken) return
      await nextTick()
      const scroller = options.scroller.value
      const heading = scroller?.querySelector<HTMLElement>(`[data-issue-year="${year}"]`)
      if (!scroller || !heading) return
      // Straight there: a smooth scroll would pass, and start loading, every cover on the way. The
      // second pass lands under the toolbar where it sticks, which it may only do once scrolled.
      for (let pass = 0; pass < 2; pass++) {
        scroller.scrollTo({ top: scroller.scrollTop + heading.getBoundingClientRect().top - headingLine(scroller), behavior: 'auto' })
      }
      activeYear.value = year
    } finally {
      if (token === jumpToken) jumpingYear.value = null
    }
  }

  return { years, activeYear, jumpingYear, jumpToYear }
}
