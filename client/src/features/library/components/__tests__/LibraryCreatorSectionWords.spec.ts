import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n'
import LibraryCreatorScanner from '../LibraryCreatorScanner.vue'
import LibraryCreatorSectionWords from '../LibraryCreatorSectionWords.vue'

function mountWords(words: string[]) {
  return mount(LibraryCreatorSectionWords, { props: { words } })
}

describe('LibraryCreatorSectionWords', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en'
  })

  it('adds a name with Enter or the button, and takes one away', async () => {
    const wrapper = mountWords(['Heimat'])
    const input = wrapper.get('input')

    await input.setValue('  Vie   pratique ')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:words')).toEqual([[['Heimat', 'Vie pratique']]])
    expect(input.element.value).toBe('')

    await input.setValue('Wissen')
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Add')!
      .trigger('click')
    expect(wrapper.emitted('update:words')![1]).toEqual([['Heimat', 'Wissen']])

    await wrapper.get('button[aria-label="Remove section name Heimat"]').trigger('click')
    expect(wrapper.emitted('update:words')![2]).toEqual([[]])
  })

  it('adds nothing for a name it has in another spelling, or one without a letter', async () => {
    const wrapper = mountWords(['Économie'])
    const input = wrapper.get('input')

    await input.setValue('ECONOMIE')
    await input.trigger('keydown', { key: 'Enter' })
    await input.setValue(' - ')
    await input.trigger('keydown', { key: 'Enter' })

    expect(wrapper.emitted('update:words')).toBeUndefined()
  })

  it('says when it is full, and takes no more', () => {
    const wrapper = mountWords(Array.from({ length: 100 }, (_, index) => `Section ${index}`))

    expect(wrapper.get('input').element.disabled).toBe(true)
    expect(wrapper.text()).toContain('This library has as many names as it can hold.')
  })

  it('is part of the scanning settings of a newspaper library only', async () => {
    const wrapper = mount(LibraryCreatorScanner, {
      props: { organizationMode: 'book_per_file', allowedFormats: [], addedAtSource: 'imported', excludePatterns: [], newspaperSectionWords: null },
    })
    expect(wrapper.findComponent(LibraryCreatorSectionWords).exists()).toBe(false)

    await wrapper.setProps({ newspaperSectionWords: ['Heimat'] })
    wrapper.getComponent(LibraryCreatorSectionWords).vm.$emit('update:words', ['Heimat', 'Wissen'])
    expect(wrapper.emitted('update:newspaperSectionWords')).toEqual([[['Heimat', 'Wissen']]])
  })
})
