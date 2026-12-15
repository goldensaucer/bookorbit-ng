import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Library } from '@bookorbit/types'
import { i18n } from '@/i18n'
import { useLibraryCreator } from '../../composables/useLibraryCreator'
import LibraryCreatorDetails from '../LibraryCreatorDetails.vue'
import LibraryCreatorFileWrite from '../LibraryCreatorFileWrite.vue'
import LibraryCreatorFolders from '../LibraryCreatorFolders.vue'
import LibraryCreatorModal from '../LibraryCreatorModal.vue'
import LibraryCreatorScanner from '../LibraryCreatorScanner.vue'

const apiMock = vi.hoisted(() => vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>())

vi.mock('@/lib/api', () => ({ api: apiMock }))

function stubViewport() {
  window.matchMedia = vi.fn<(query: string) => unknown>().mockImplementation((query: string) => ({
    matches: query.includes('min-width'),
    media: query,
    onchange: null,
    addEventListener: vi.fn<() => void>(),
    removeEventListener: vi.fn<() => void>(),
    addListener: vi.fn<() => void>(),
    removeListener: vi.fn<() => void>(),
    dispatchEvent: vi.fn<() => void>(),
  })) as unknown as typeof window.matchMedia
}

function navButton(wrapper: VueWrapper, label: string) {
  const button = wrapper.findAll('nav button').find((candidate) => candidate.text().startsWith(label))
  if (!button) throw new Error(`No section named ${label}`)
  return button
}

async function mountCreator(props: Record<string, unknown> = {}) {
  const wrapper = shallowMount(LibraryCreatorModal, { props, attachTo: document.body, global: { stubs: { teleport: true } } })
  await flushPromises()
  return wrapper
}

async function choose(wrapper: VueWrapper, contentType: Library['contentType']) {
  wrapper.getComponent(LibraryCreatorDetails).vm.$emit('update:contentType', contentType)
  await flushPromises()
}

describe('LibraryCreatorModal for a newspaper library', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en'
    stubViewport()
    apiMock.mockImplementation(async () => new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } }))
  })

  afterEach(() => {
    document.body.innerHTML = ''
    apiMock.mockReset()
    vi.restoreAllMocks()
  })

  it('starts a newspaper library with tall cells and its own icon, and says what it holds', async () => {
    const wrapper = await mountCreator()
    wrapper.getComponent(LibraryCreatorDetails).vm.$emit('update:name', 'Papers')

    await choose(wrapper, 'newspapers')

    expect(wrapper.getComponent(LibraryCreatorDetails).props()).toMatchObject({
      contentType: 'newspapers',
      coverAspectRatio: '2/3',
      icon: 'ScrollText',
    })
    expect(navButton(wrapper, 'Library').text()).toContain('Papers · Newspapers')
    wrapper.unmount()
  })

  it('swaps the starting icon and cell shape with the kind, but keeps an icon the person picked', async () => {
    const wrapper = await mountCreator()

    await choose(wrapper, 'magazines')
    expect(wrapper.getComponent(LibraryCreatorDetails).props()).toMatchObject({ coverAspectRatio: '3/4', icon: 'Newspaper' })
    await choose(wrapper, 'newspapers')
    expect(wrapper.getComponent(LibraryCreatorDetails).props()).toMatchObject({ coverAspectRatio: '2/3', icon: 'ScrollText' })

    wrapper.getComponent(LibraryCreatorDetails).vm.$emit('update:icon', 'Feather')
    await choose(wrapper, 'magazines')
    expect(wrapper.getComponent(LibraryCreatorDetails).props('icon')).toBe('Feather')
    wrapper.unmount()
  })

  it('keeps one issue per file, with a note that says why', async () => {
    const wrapper = await mountCreator()
    await choose(wrapper, 'newspapers')

    await navButton(wrapper, 'Scanning').trigger('click')

    expect(wrapper.getComponent(LibraryCreatorScanner).props()).toMatchObject({
      organizationMode: 'book_per_file',
      organizationModeLocked: true,
      organizationModeLockedNote: "Newspaper libraries always keep one issue per file, so each day's paper gets its own date and front page.",
    })
    wrapper.unmount()
  })

  it('previews its folders as a newspaper library, and names its files by day', async () => {
    const wrapper = await mountCreator()
    await choose(wrapper, 'newspapers')

    await navButton(wrapper, 'Folders').trigger('click')
    expect(wrapper.getComponent(LibraryCreatorFolders).props()).toMatchObject({ magazines: true, newspapers: true })
    await navButton(wrapper, 'File updates').trigger('click')
    expect(wrapper.getComponent(LibraryCreatorFileWrite).props()).toMatchObject({ magazines: true, newspapers: true })
    wrapper.unmount()
  })

  it('previews a magazine library as before', async () => {
    const wrapper = await mountCreator()
    await choose(wrapper, 'magazines')

    await navButton(wrapper, 'Folders').trigger('click')

    expect(wrapper.getComponent(LibraryCreatorFolders).props()).toMatchObject({ magazines: true, newspapers: false })
    wrapper.unmount()
  })

  it('shows what an existing newspaper library holds, without letting it change', async () => {
    const library = {
      ...useLibraryCreator().form,
      id: 9,
      name: 'Papers',
      icon: 'ScrollText',
      contentType: 'newspapers',
      organizationMode: 'book_per_file',
      folders: [{ id: 1, path: '/papers', createdAt: '2026-01-01T00:00:00.000Z' }],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as unknown as Library

    const wrapper = await mountCreator({ library })

    expect(wrapper.getComponent(LibraryCreatorDetails).props()).toMatchObject({ contentType: 'newspapers', contentTypeLocked: true })
    wrapper.unmount()
  })

  it('takes the names of its supplements, shows them to the preview and saves them, which a magazine library does not', async () => {
    const wrapper = await mountCreator()
    const details = () => wrapper.getComponent(LibraryCreatorDetails)
    details().vm.$emit('update:name', 'Papers')
    await choose(wrapper, 'newspapers')
    await navButton(wrapper, 'Scanning').trigger('click')
    expect(wrapper.getComponent(LibraryCreatorScanner).props('newspaperSectionWords')).toEqual([])

    wrapper.getComponent(LibraryCreatorScanner).vm.$emit('update:newspaperSectionWords', ['Heimat'])
    await navButton(wrapper, 'Folders').trigger('click')
    expect(wrapper.getComponent(LibraryCreatorFolders).props('newspaperSectionWords')).toEqual(['Heimat'])
    wrapper.getComponent(LibraryCreatorFolders).vm.$emit('update:folders', ['/papers'])
    await flushPromises()

    const savedBodies = () =>
      apiMock.mock.calls
        .filter(([url, init]) => url === '/api/v1/libraries' && init?.method === 'POST')
        .map(([, init]) => JSON.parse(init!.body as string) as Partial<Library>)
    const saveButton = () => wrapper.findAll('button').find((button) => button.text() === 'Create library')!
    await saveButton().trigger('click')
    await flushPromises()
    expect(savedBodies()).toEqual([expect.objectContaining({ contentType: 'newspapers', newspaperSectionWords: ['Heimat'] })])

    await navButton(wrapper, 'Library').trigger('click')
    await choose(wrapper, 'magazines')
    await saveButton().trigger('click')
    await flushPromises()
    expect(savedBodies()[1]).toMatchObject({ contentType: 'magazines' })
    expect(savedBodies()[1]).not.toHaveProperty('newspaperSectionWords')
    await navButton(wrapper, 'Scanning').trigger('click')
    expect(wrapper.getComponent(LibraryCreatorScanner).props('newspaperSectionWords')).toBeNull()
    wrapper.unmount()
  })
})
