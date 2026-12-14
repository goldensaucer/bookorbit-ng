import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { Library } from '@bookorbit/types'
import { usePeriodicalKind } from '../usePeriodicalKind'

const mocks = vi.hoisted(() => ({ libraries: null as unknown as { value: Library[] } }))
vi.mock('@/features/library/composables/useLibraries', () => ({ useLibraries: () => ({ libraries: mocks.libraries }) }))

function library(id: number, name: string, contentType: Library['contentType']): Library {
  return { id, name, contentType } as Library
}

describe('usePeriodicalKind', () => {
  beforeEach(() => {
    mocks.libraries = ref([library(1, 'Books', 'books'), library(2, 'Magazines', 'magazines'), library(3, 'Papers', 'newspapers')])
  })

  it('tells a newspaper from a magazine by the library an issue sits in', () => {
    const { kindOfLibrary } = usePeriodicalKind()

    expect([kindOfLibrary(2), kindOfLibrary(3)]).toEqual(['magazine', 'newspaper'])
    expect([kindOfLibrary(1), kindOfLibrary(99), kindOfLibrary(null), kindOfLibrary(undefined)]).toEqual([null, null, null, null])
  })

  it('calls a title a newspaper when one of the libraries it is listed with is a newspaper library', () => {
    const { isNewspaperIn } = usePeriodicalKind()

    expect(isNewspaperIn(['Papers'])).toBe(true)
    expect(isNewspaperIn(['Magazines', 'Papers'])).toBe(true)
    expect([isNewspaperIn(['Magazines']), isNewspaperIn([]), isNewspaperIn(null), isNewspaperIn(undefined)]).toEqual([false, false, false, false])
  })
})
