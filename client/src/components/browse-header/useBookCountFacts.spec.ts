import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { describe, expect, it } from 'vitest'
import { useBookCountFacts, type CountedItem } from './useBookCountFacts'

function factTexts(matching: number | null, item?: CountedItem): string[] {
  let texts: string[] = []
  mount(
    defineComponent({
      setup() {
        const { bookCountFacts } = useBookCountFacts()
        texts = bookCountFacts({ bookCount: 1200, workCount: 1048 }, matching, item).map((fact) => fact.text)
        return () => null
      },
    }),
  )
  return texts
}

describe('useBookCountFacts', () => {
  it('counts books, then the editions behind them', () => {
    expect(factTexts(null)).toEqual(['1,048 books', '1,200 editions'])
  })

  it('counts a magazine library in issues', () => {
    expect(factTexts(null, 'issues')).toEqual(['1,048 issues', '1,200 editions'])
    expect(factTexts(52, 'issues')).toEqual(['52 of 1,048 issues'])
  })
})
