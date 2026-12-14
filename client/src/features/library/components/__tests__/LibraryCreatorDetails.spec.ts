import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { LibraryContentType } from '@bookorbit/types'
import LibraryCreatorDetails from '../LibraryCreatorDetails.vue'

function mountDetails(props: Partial<{ contentType: LibraryContentType; contentTypeLocked: boolean }> = {}) {
  return mount(LibraryCreatorDetails, {
    props: { name: 'Papers', icon: 'ScrollText', coverAspectRatio: '2/3', contentType: 'books', ...props },
    global: { stubs: { IconPicker: true } },
  })
}

function contentOptions(wrapper: ReturnType<typeof mountDetails>) {
  return wrapper.findAll('input[name="library-content-type"]')
}

describe('LibraryCreatorDetails', () => {
  it('offers books, magazines and newspapers as what a new library holds', () => {
    const wrapper = mountDetails()

    expect(contentOptions(wrapper).map((input) => input.attributes('value'))).toEqual(['books', 'magazines', 'newspapers'])
    expect(wrapper.text()).toContain('Newspapers')
    expect(wrapper.text()).toContain("One day's paper per file, read from the file name and browsed by month")
  })

  it('asks for the chosen kind', async () => {
    const wrapper = mountDetails()

    await contentOptions(wrapper)[2]!.setValue(true)

    expect(wrapper.emitted('update:contentType')).toEqual([['newspapers']])
  })

  it('shows only what an existing library holds, locked', () => {
    const wrapper = mountDetails({ contentType: 'newspapers', contentTypeLocked: true })
    const options = contentOptions(wrapper)

    expect(options.map((input) => input.attributes('value'))).toEqual(['newspapers'])
    expect(options[0]!.attributes('disabled')).toBeDefined()
  })
})
