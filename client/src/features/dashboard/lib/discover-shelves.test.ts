import { describe, expect, it } from 'vitest'
import type { ScrollerConfig, ScrollerType } from '@bookorbit/types'

import { discoverShelvesOf } from './discover-shelves'

function shelf(id: string, type: ScrollerType): ScrollerConfig {
  return { id, type, label: type, enabled: true, order: Number(id), limit: 20, rows: 1 }
}

describe('discoverShelvesOf', () => {
  it('marks the plain suggestions shelf and leaves shelves of library books out', () => {
    const places = discoverShelvesOf([shelf('1', 'recently-added'), shelf('2', 'suggested'), shelf('3', 'random')])

    expect([...places]).toEqual([['2', {}]])
  })

  it('gives each shelf of a kind the next group, in the order the shelves stand', () => {
    const places = discoverShelvesOf([
      shelf('1', 'because-you-read'),
      shelf('2', 'suggested-genre'),
      shelf('3', 'because-you-read'),
      shelf('4', 'continue-reading'),
      shelf('5', 'because-you-read'),
      shelf('6', 'suggested-genre'),
    ])

    expect([...places]).toEqual([
      ['1', { group: { kind: 'because-you-read', position: 0 } }],
      ['2', { group: { kind: 'suggested-genre', position: 0 } }],
      ['3', { group: { kind: 'because-you-read', position: 1 } }],
      ['5', { group: { kind: 'because-you-read', position: 2 } }],
      ['6', { group: { kind: 'suggested-genre', position: 1 } }],
    ])
  })

  it('has nothing to place on a dashboard with no shelves', () => {
    expect(discoverShelvesOf([]).size).toBe(0)
  })
})
