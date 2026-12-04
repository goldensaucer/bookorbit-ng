import { compareArchiveEntryNames, coverFirst, isArchiveImageFile, isHiddenArchivePath } from './archive-image-utils';

describe('archive-image-utils', () => {
  it('detects supported image file extensions case-insensitively', () => {
    expect(isArchiveImageFile('cover.JPG')).toBe(true);
    expect(isArchiveImageFile('folder/page.png')).toBe(true);
  });

  it('returns false for non-image or extensionless entries', () => {
    expect(isArchiveImageFile('metadata.txt')).toBe(false);
    expect(isArchiveImageFile('cover')).toBe(false);
  });

  it('detects hidden paths in nested archive entries', () => {
    expect(isHiddenArchivePath('.hidden.jpg')).toBe(true);
    expect(isHiddenArchivePath('folder/.hidden/page.jpg')).toBe(true);
    expect(isHiddenArchivePath('folder/page.jpg')).toBe(false);
  });

  it('sorts archive entries by natural filename order', () => {
    const entries = ['page10.jpg', 'Page1.JPG', 'page2.jpg'];
    expect(entries.toSorted(compareArchiveEntryNames)).toEqual(['Page1.JPG', 'page2.jpg', 'page10.jpg']);
  });

  it('sorts a complete base filename before a filename that extends its stem', () => {
    const entries = ['IMG_0004_Seite_001_1L.jpg', 'IMG.jpg'];
    expect(entries.toSorted(compareArchiveEntryNames)).toEqual(['IMG.jpg', 'IMG_0004_Seite_001_1L.jpg']);
  });

  describe('coverFirst', () => {
    const byName = (name: string) => name;

    it('skips a scan credit page that sorts ahead of numbered pages', () => {
      const pages = ['issue/-x-x-retromags-x-x-.jpg', 'issue/000.jpg', 'issue/001_a.jpg', 'issue/001_b.jpg'];
      expect(coverFirst(pages, byName)).toEqual(['issue/000.jpg', 'issue/-x-x-retromags-x-x-.jpg', 'issue/001_a.jpg', 'issue/001_b.jpg']);
    });

    it('prefers an image named cover wherever it sorts', () => {
      expect(coverFirst(['001.jpg', '002.jpg', 'Cover_front.jpg'], byName)[0]).toBe('Cover_front.jpg');
      expect(coverFirst(['!cover.jpg', '000.jpg'], byName)[0]).toBe('!cover.jpg');
      expect(coverFirst(['001.jpg', 'coverage.jpg'], byName)[0]).toBe('001.jpg');
    });

    it('keeps the order when the first image is a page', () => {
      expect(coverFirst(['000.jpg', '001.jpg', 'zz_scanner.jpg'], byName)).toEqual(['000.jpg', '001.jpg', 'zz_scanner.jpg']);
      expect(coverFirst(['IMG.jpg', 'IMG_0004_Seite_001_1L.jpg'], byName)[0]).toBe('IMG.jpg');
      expect(coverFirst(['_001.jpg', '_002.jpg'], byName)[0]).toBe('_001.jpg');
      expect(coverFirst(['alpha.jpg', 'beta.jpg', 'page1.jpg'], byName)[0]).toBe('alpha.jpg');
      expect(coverFirst(['~~~.jpg'], byName)).toEqual(['~~~.jpg']);
      expect(coverFirst([], byName)).toEqual([]);
    });
  });
});
