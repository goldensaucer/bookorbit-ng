import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { sampleLibraryFiles } from './library-file-sample';

describe('sampleLibraryFiles', () => {
  let root: string;

  async function touch(...paths: string[]) {
    for (const path of paths) {
      await mkdir(join(root, path, '..'), { recursive: true });
      await writeFile(join(root, path), '');
    }
  }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'bookorbit-sample-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('takes the first and last issue of every magazine before a third from any', async () => {
    await touch(
      'Wired/Wired 2024-01.pdf',
      'Wired/Wired 2024-02.pdf',
      'Wired/Wired 2024-03.pdf',
      'Byte/Byte 1985-01.pdf',
      'Byte/Byte 1985-02.pdf',
      'Loose 2020-05.cbz',
    );

    expect(await sampleLibraryFiles(root, { limit: 5, maxEntries: 100 })).toEqual([
      'Loose 2020-05.cbz',
      'Byte/Byte 1985-01.pdf',
      'Wired/Wired 2024-01.pdf',
      'Byte/Byte 1985-02.pdf',
      'Wired/Wired 2024-03.pdf',
    ]);
  });

  it('skips hidden entries and files a library would not read', async () => {
    await touch('.trash/Old 2001-01.pdf', 'Wired/.Wired 2024-01.pdf', 'Wired/notes.txt', 'Wired/Wired 2024-02.pdf');

    expect(await sampleLibraryFiles(root, { limit: 5, maxEntries: 100 })).toEqual(['Wired/Wired 2024-02.pdf']);
  });

  it('stops reading after its entry budget', async () => {
    await touch('A/A 1.pdf', 'B/B 1.pdf', 'C/C 1.pdf');

    // The root's three folders and A's one file use the budget up.
    expect(await sampleLibraryFiles(root, { limit: 5, maxEntries: 4 })).toEqual(['A/A 1.pdf']);
  });
});
