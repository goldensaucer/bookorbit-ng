const ARCHIVE_ENTRY_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function extensionIndex(path: string): number {
  const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const dot = path.lastIndexOf('.');
  return dot > separator + 1 ? dot : path.length;
}

export function compareArchiveEntryNames(a: string, b: string): number {
  const aExtension = extensionIndex(a);
  const bExtension = extensionIndex(b);
  return (
    ARCHIVE_ENTRY_COLLATOR.compare(a.slice(0, aExtension), b.slice(0, bExtension)) ||
    ARCHIVE_ENTRY_COLLATOR.compare(a.slice(aExtension), b.slice(bExtension))
  );
}

const COVER_STEM_RE = /^[^\p{L}\p{N}]*(?:cover|front|folder)(?!\p{L})/iu;
// A name that starts with a symbol and holds no page number: how a scan group's credit page sorts first.
const LEADING_INSERT_RE = /^[^\p{L}\p{N}](?!.*\p{N})/u;

function imageStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

/**
 * Archive images in page order with the cover moved first. Scan groups often name a credit page so
 * it sorts ahead of the scans ("-x-x-retromags-x-x-.jpg" before "000.jpg"), so leading images that
 * start with a symbol and carry no page number are passed over. A file named "cover" always wins.
 * The reader keeps the archive's own order, so saved reading positions do not move.
 */
export function coverFirst<T>(sortedImages: readonly T[], nameOf: (image: T) => string): T[] {
  const stems = sortedImages.map((image) => imageStem(nameOf(image)));
  const namedAt = stems.findIndex((stem) => COVER_STEM_RE.test(stem));
  const firstPageAt = stems.findIndex((stem) => !LEADING_INSERT_RE.test(stem));
  const coverAt = namedAt !== -1 ? namedAt : firstPageAt;
  if (coverAt <= 0) return [...sortedImages];
  return [sortedImages[coverAt]!, ...sortedImages.filter((_, index) => index !== coverAt)];
}
