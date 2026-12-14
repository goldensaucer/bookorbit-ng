import { ref } from 'vue'
import type { IssueMonths, IssuePeriod, SeriesBooksPage } from '@bookorbit/types'

/**
 * The month a long newspaper's page lists, and the months its run holds. The page hands this to the
 * listing, which asks the server for a month at a time and reports back what the first page said.
 */
export function useIssueMonthPaging() {
  /** The run counted by month; null where the page lists the whole run, as it does for a magazine. */
  const issueMonths = ref<IssueMonths | null>(null)
  /** The month the loaded pages list. */
  const period = ref<IssuePeriod | null>(null)
  let listedScope = ''
  let chosen: { period: IssuePeriod; scope: string } | null = null

  /** The month the reader picked in this listing. A pick made in another library or kind may hold nothing here, so it is dropped. */
  function chosenIn(scope: string): IssuePeriod | null {
    if (chosen && chosen.scope !== scope) chosen = null
    return chosen?.period ?? null
  }

  /** Takes what the first page of a listing said about its run; null clears it. */
  function listed(scope: string, page: Pick<SeriesBooksPage, 'issueMonths' | 'issuePeriod'> | null) {
    listedScope = scope
    issueMonths.value = page?.issueMonths ?? null
    period.value = page?.issuePeriod ?? null
  }

  /** Picks another month of the listing in view. The caller loads the first page again. */
  function choose(next: IssuePeriod) {
    chosen = { period: next, scope: listedScope }
  }

  return { issueMonths, period, chosenIn, listed, choose }
}

export type IssueMonthPaging = ReturnType<typeof useIssueMonthPaging>
