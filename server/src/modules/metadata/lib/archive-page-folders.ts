import { createExtractorFromFile, UnrarError } from 'node-unrar-js';

import { readCbzZipIndex } from '../../../common/cbz-zip-reader';
import { detectComicContainerFormat } from '../../../common/comic-format-detect';
import { compareArchiveEntryNames, coverFirst, isArchiveImageFile, isHiddenArchivePath } from './archive-image-utils';

async function listCbrEntryNames(absolutePath: string): Promise<string[]> {
  const extractor = await createExtractorFromFile({ filepath: absolutePath });
  const names: string[] = [];
  try {
    // Read to the end: the archive closes only once the list is exhausted or fails.
    for (const header of extractor.getFileList().fileHeaders) {
      if (!header.flags.directory) names.push(header.name);
    }
  } catch (err) {
    // Some RAR 1.5 archives fail at the end-of-archive marker after listing every file.
    if (!(err instanceof UnrarError) || names.length === 0) throw err;
  }
  return names;
}

async function listEntryNames(absolutePath: string, format: 'cbz' | 'cbr'): Promise<string[]> {
  const actual = await detectComicContainerFormat(absolutePath, format);
  if (actual === 'cbr') return listCbrEntryNames(absolutePath);
  if (actual !== 'cbz') return [];
  const index = await readCbzZipIndex(absolutePath);
  return index ? index.entries.map((entry) => entry.name).filter((name) => !name.endsWith('/')) : [];
}

/**
 * The folders inside a comic archive that hold its cover page, innermost first. Scan groups often
 * name that folder after the issue (`nintendo_power_022_-_1991_mar/`). Reads the archive's file
 * list only, never a page. CB7 is not read: listing it means loading the whole archive.
 */
export async function readArchivePageFolders(absolutePath: string, format: string): Promise<string[]> {
  const kind = format.toLowerCase();
  if (kind !== 'cbz' && kind !== 'cbr') return [];
  try {
    const images = (await listEntryNames(absolutePath, kind))
      .map((name) => name.replace(/\\/g, '/'))
      .filter((name) => isArchiveImageFile(name) && !isHiddenArchivePath(name))
      .sort(compareArchiveEntryNames);
    const cover = coverFirst(images, (name) => name)[0];
    return cover ? cover.split('/').slice(0, -1).filter(Boolean).reverse() : [];
  } catch {
    return [];
  }
}
