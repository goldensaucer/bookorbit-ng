import { useI18n } from 'vue-i18n'
import { formatNumber } from '@/i18n/formatters'
import { entityCount, type CountableEntity } from '@/lib/entity-count'
import type { BrowseHeaderFact } from './browse-header'

/** What the count names: a magazine library holds issues. */
export type CountedItem = 'books' | 'issues'

const COUNT_KEYS: Record<CountedItem, { count: string; of: string }> = {
  books: { count: 'components.browseHeader.facts.books', of: 'components.browseHeader.facts.booksOf' },
  issues: { count: 'components.browseHeader.facts.issues', of: 'components.browseHeader.facts.issuesOf' },
}

/**
 * The counts that open a browse header's facts. Books count as the list shows them, with linked
 * editions folded into one, and the editions behind them follow when there are more. Pass `matching`
 * while something narrows the list and the books read "N of M" alone.
 */
export function useBookCountFacts() {
  const { t } = useI18n()

  function bookCountFacts(
    entity: CountableEntity | null | undefined,
    matching: number | null = null,
    item: CountedItem = 'books',
  ): BrowseHeaderFact[] {
    const total = entity ? entityCount(entity) : null
    if (total === null) return []
    const keys = COUNT_KEYS[item]
    if (matching !== null) {
      return [{ key: 'count', text: t(keys.of, { matching: formatNumber(matching), total }) }]
    }
    const facts: BrowseHeaderFact[] = [{ key: 'count', text: t(keys.count, { count: total }) }]
    const editions = entity?.bookCount ?? 0
    if (editions > total) {
      facts.push({ key: 'editions', text: t('components.browseHeader.facts.editions', { count: editions }), hideOnPhone: true })
    }
    return facts
  }

  return { bookCountFacts }
}
