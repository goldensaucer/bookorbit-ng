import { describe, expect, it } from 'vitest'
import { goodreadsUrl, hardcoverSearchUrl, matchesFilter, requestRoute } from '../lib/discover-links'

describe('discover links', () => {
  it('points at the Goodreads edition', () => {
    expect(goodreadsUrl({ goodreadsBookId: '50202953' })).toBe('https://www.goodreads.com/book/show/50202953')
  })

  it('searches Hardcover for the title and author, escaped', () => {
    expect(hardcoverSearchUrl({ title: 'Jonathan Strange & Mr Norrell', author: 'Susanna Clarke' })).toBe(
      'https://hardcover.app/search?q=Jonathan%20Strange%20%26%20Mr%20Norrell%20Susanna%20Clarke',
    )
    expect(hardcoverSearchUrl({ title: 'Beowulf', author: null })).toBe('https://hardcover.app/search?q=Beowulf')
  })

  it('opens the request search on the book, without an author when none is known', () => {
    expect(requestRoute({ title: 'Piranesi', author: 'Susanna Clarke' })).toEqual({
      name: 'book-requests',
      query: { tab: 'search', title: 'Piranesi', author: 'Susanna Clarke' },
    })
    expect(requestRoute({ title: 'Beowulf', author: null })).toEqual({ name: 'book-requests', query: { tab: 'search', title: 'Beowulf' } })
  })

  it('splits suggestions by whether the library has them', () => {
    const owned = { libraryBook: { id: 1, readStatus: null } }
    const missing = { libraryBook: null }

    expect(matchesFilter(owned, 'all') && matchesFilter(missing, 'all')).toBe(true)
    expect([matchesFilter(owned, 'new'), matchesFilter(missing, 'new')]).toEqual([false, true])
    expect([matchesFilter(owned, 'owned'), matchesFilter(missing, 'owned')]).toEqual([true, false])
  })
})
