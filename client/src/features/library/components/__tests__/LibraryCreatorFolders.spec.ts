import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LibraryStats, MagazineIssueParse } from '@bookorbit/types'
import type { FolderCheck } from '../../composables/useLibraryCreator'
import LibraryCreatorFolders from '../LibraryCreatorFolders.vue'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

function parsed(overrides: Partial<MagazineIssueParse>): MagazineIssueParse {
  return {
    magazineName: null,
    issueDate: null,
    precision: null,
    issueNumber: null,
    issueVolume: null,
    kind: 'regular',
    label: null,
    sortKey: null,
    ...overrides,
  }
}

describe('LibraryCreatorFolders', () => {
  it('adds a pasted path from the always-visible path field', async () => {
    const wrapper = mountFolders()

    await wrapper.get('#manual-folder-path').setValue('/books/fiction')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('update:folders')).toEqual([[['/books/fiction']]])
  })

  it('rejects a relative path with a message tied to the field', async () => {
    const wrapper = mountFolders()

    await wrapper.get('#manual-folder-path').setValue('books')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('update:folders')).toBeUndefined()
    expect(wrapper.get('#manual-folder-error').text()).toBe('Enter an absolute server path beginning with /.')
    expect(wrapper.get('#manual-folder-path').attributes('aria-describedby')).toBe('manual-folder-error')
  })

  it('shows each folder check beside its folder', () => {
    const wrapper = mountFolders({
      folders: ['/books/fantasy', '/books/comics', '/books/missing', '/books/new'],
      checks: {
        '/books/fantasy': { state: 'checked', accessible: true, fileCount: 1250 },
        '/books/comics': { state: 'checked', accessible: true, fileCount: 11, overlapLibrary: 'Comics' },
        '/books/missing': { state: 'checked', accessible: false, fileCount: 0 },
        '/books/new': { state: 'checking' },
      },
    })

    const rows = wrapper.findAll('li')
    expect(rows[0]!.text()).toContain('1,250 files')
    expect(rows[1]!.text()).toContain('Overlaps Comics')
    expect(rows[2]!.text()).toContain('Not accessible')
    expect(rows[3]!.text()).toContain('Checking')
    expect(wrapper.text()).toContain('1,261 matching files')
  })

  it('bolds the folder name and keeps the parent path quiet', () => {
    const wrapper = mountFolders({ folders: ['/mnt/media/books/Novels'] })
    const path = wrapper.get('li p')

    expect(path.findAll('span').map((span) => span.text())).toEqual(['/mnt/media/books/', 'Novels'])
  })

  it('asks for a recheck of one folder after a failed check', async () => {
    const wrapper = mountFolders({ folders: ['/books'], checks: { '/books': { state: 'failed' } } })

    await wrapper.get('button[aria-label="Check /books again"]').trigger('click')

    expect(wrapper.emitted('check')).toEqual([[['/books']]])
  })

  it('shows what an existing library holds before any folder is rechecked', () => {
    const stats: LibraryStats = { totalBooks: 455, totalSizeBytes: 787_300_000, formatCounts: { epub: 378, pdf: 6 } }
    const wrapper = mountFolders({ folders: ['/books'], stats })

    expect(wrapper.text()).toContain('455 books')
    expect(wrapper.text()).toContain('EPUB')
  })

  describe('magazine issue preview', () => {
    afterEach(() => {
      vi.useRealTimers()
      mocks.api.mockReset()
    })

    it('shows how a few files from the folders will read as issues', async () => {
      vi.useFakeTimers()
      mocks.api.mockResolvedValue({
        ok: true,
        json: async () => ({
          samples: [
            {
              folder: '/magazines',
              relativePath: 'Wired/Wired 2024-03.pdf',
              issue: parsed({ magazineName: 'Wired', issueDate: '2024-03-01', label: 'March 2024' }),
            },
          ],
        }),
      })

      const wrapper = mountFolders({ folders: ['/magazines'], magazines: true })
      await vi.advanceTimersByTimeAsync(300)
      await flushPromises()

      expect(mocks.api).toHaveBeenCalledWith('/api/v1/libraries/magazine-issues/preview', expect.objectContaining({ method: 'POST' }))
      expect(JSON.parse(mocks.api.mock.calls[0]![1]!.body as string)).toEqual({ paths: ['/magazines'] })
      expect(wrapper.get('[data-testid="magazine-issue-preview-row"]').text()).toContain('Wired·March 2024')
    })

    it('leaves the preview out of a books library', async () => {
      vi.useFakeTimers()
      const wrapper = mountFolders({ folders: ['/books'] })
      await vi.advanceTimersByTimeAsync(300)

      expect(wrapper.find('[data-testid="magazine-issue-preview"]').exists()).toBe(false)
      expect(mocks.api).not.toHaveBeenCalled()
    })
  })
})

function mountFolders(
  props: {
    folders?: string[]
    checks?: Record<string, FolderCheck>
    stats?: LibraryStats | null
    magazines?: boolean
  } = {},
) {
  return mount(LibraryCreatorFolders, {
    props: {
      folders: props.folders ?? [],
      checks: props.checks ?? {},
      stats: props.stats ?? null,
      magazines: props.magazines ?? false,
    },
    global: {
      stubs: {
        FolderPickerModal: true,
      },
    },
  })
}
