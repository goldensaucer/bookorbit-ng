import { describe, expect, it } from 'vitest'

import { seriesEditTarget } from './series-edit-target'

describe('seriesEditTarget', () => {
  it('steps through the page and opens at its first book when the page holds the whole title', () => {
    expect(seriesEditTarget([4, 5, 6], null)).toEqual({ ids: [4, 5, 6], openAt: 4 })
  })

  it('steps through the whole title and opens at the month in view', () => {
    expect(seriesEditTarget([5, 6], [9, 8, 5, 6, 2])).toEqual({ ids: [9, 8, 5, 6, 2], openAt: 5 })
  })

  it('opens at the first book of the month the user may edit', () => {
    expect(seriesEditTarget([7, 6], [9, 6, 2])).toEqual({ ids: [9, 6, 2], openAt: 6 })
  })

  it('opens at the start of the title when nothing in view can be edited', () => {
    expect(seriesEditTarget([], [9, 8])).toEqual({ ids: [9, 8], openAt: 9 })
  })

  it('has no target without a book to edit', () => {
    expect(seriesEditTarget([], null)).toBeNull()
    expect(seriesEditTarget([4], [])).toBeNull()
  })
})
