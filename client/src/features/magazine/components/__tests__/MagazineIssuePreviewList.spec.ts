import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { MagazineIssueParse, MagazineIssuePreviewSample } from '@bookorbit/types'
import MagazineIssuePreviewList from '../MagazineIssuePreviewList.vue'

function sample(relativePath: string, issue: Partial<MagazineIssueParse>): MagazineIssuePreviewSample {
  return {
    folder: '/magazines',
    relativePath,
    issue: {
      magazineName: null,
      issueDate: null,
      precision: null,
      issueNumber: null,
      issueVolume: null,
      kind: 'regular',
      label: null,
      sortKey: null,
      ...issue,
    },
  }
}

function mountList(props: Partial<{ samples: MagazineIssuePreviewSample[]; loading: boolean; failed: boolean }> = {}) {
  return mount(MagazineIssuePreviewList, { props: { samples: [], loading: false, failed: false, ...props } })
}

describe('MagazineIssuePreviewList', () => {
  it('names each file the way the library will, with its path below', () => {
    const wrapper = mountList({
      samples: [
        sample('Wired/Wired 2024-03.pdf', { magazineName: 'Wired', label: 'March 2024' }),
        sample('Wired/Wired Annual 2023.pdf', { magazineName: 'Wired', label: '2023', kind: 'annual' }),
      ],
    })

    const rows = wrapper.findAll('[data-testid="magazine-issue-preview-row"]').map((row) => row.text())
    expect(rows[0]).toContain('Wired·March 2024')
    expect(rows[0]).toContain('Wired/Wired 2024-03.pdf')
    expect(rows[1]).toContain('Annual')
  })

  it('warns about a file that names no date or number, and one with no magazine', () => {
    const wrapper = mountList({ samples: [sample('Wired/scan0001.pdf', { magazineName: 'Wired' }), sample('2024-03.pdf', { label: 'March 2024' })] })

    const rows = wrapper.findAll('[data-testid="magazine-issue-preview-row"]').map((row) => row.text())
    expect(rows[0]).toContain('No date or number found, sorts last')
    expect(rows[1]).toContain('No magazine name·March 2024')
    expect(rows[1]).not.toContain('sorts last')
  })

  it('says when it is reading, when it failed and when nothing was found', () => {
    expect(mountList({ loading: true }).text()).toContain('Reading a few files...')
    expect(mountList({ failed: true }).get('[role="alert"]').text()).toBe('Could not read these folders for a preview.')
    expect(mountList().text()).toContain('No issue files found in these folders yet.')
  })
})
