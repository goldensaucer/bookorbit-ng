import { readdir } from 'fs/promises';
import { join, relative, sep } from 'path';

import { isPrimaryFormat } from '../scanner/lib/classify';

export type LibraryFileSampleOptions = {
  limit: number;
  /** Directory entries read before the walk stops, so a vast folder answers as fast as a small one. */
  maxEntries: number;
};

/**
 * A few book files below a folder, spread across its subfolders: each folder gives its first and
 * last file in name order before any gives a third. Paths come back relative to `root`, with `/`.
 */
export async function sampleLibraryFiles(root: string, options: LibraryFileSampleOptions): Promise<string[]> {
  const folders: string[][] = [];
  let budget = options.maxEntries;

  async function walk(dir: string): Promise<void> {
    if (budget <= 0) return;
    const entries = (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => !entry.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, budget);
    budget -= entries.length;
    const files = entries.filter((entry) => entry.isFile() && isPrimaryFormat(entry.name)).map((entry) => join(dir, entry.name));
    if (files.length > 0) folders.push(files);
    for (const entry of entries) {
      if (entry.isDirectory()) await walk(join(dir, entry.name));
    }
  }

  await walk(root);

  const picks: string[] = [];
  for (let round = 0; picks.length < options.limit; round++) {
    let picked = false;
    for (const files of folders) {
      const file = endsFirst(files, round);
      if (!file) continue;
      picks.push(file);
      picked = true;
      if (picks.length >= options.limit) break;
    }
    if (!picked) break;
  }
  return picks.map((file) => relative(root, file).split(sep).join('/'));
}

/** The `round`-th file taken from alternate ends: first, last, second, second last. */
function endsFirst(files: readonly string[], round: number): string | undefined {
  if (round >= files.length) return undefined;
  const fromStart = Math.floor(round / 2);
  return round % 2 === 0 ? files[fromStart] : files[files.length - 1 - fromStart];
}
