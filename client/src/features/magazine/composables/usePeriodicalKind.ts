import { periodicalKindOf, type PeriodicalKind } from '@bookorbit/types'
import { useLibraries } from '@/features/library/composables/useLibraries'

/** Tells a newspaper from a magazine by the library it sits in, where a card or a row names the kind. */
export function usePeriodicalKind() {
  const { libraries } = useLibraries()

  function kindOfLibrary(libraryId: number | null | undefined): PeriodicalKind | null {
    if (libraryId == null) return null
    return periodicalKindOf(libraries.value.find((library) => library.id === libraryId)?.contentType)
  }

  /** For a title listed with the names of its libraries: a newspaper when one of them is a newspaper library. */
  function isNewspaperIn(libraryNames: readonly string[] | null | undefined): boolean {
    if (!libraryNames?.length) return false
    return libraries.value.some((library) => library.contentType === 'newspapers' && libraryNames.includes(library.name))
  }

  return { kindOfLibrary, isNewspaperIn }
}
