vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return {
    ...actual,
    readdir: vi.fn().mockResolvedValue([]),
    stat: vi.fn().mockResolvedValue({ isFile: () => true, ino: 2001n, size: 1024, mtime: new Date('2024-01-01') }),
  };
});

import { Logger } from '@nestjs/common';

import { LibraryOperationGate } from '../../common/services/library-operation-gate.service';
import { SelfWriteRegistry } from '../../common/services/self-write-registry.service';
import type { HandEditedIssue } from '../magazine/lib/magazine-issue-naming';
import { ScanJobStore } from './scan-job-store.service';
import { ScannerService } from './scanner.service';

const COURIER = 'The Daily Courier';
const courier = (day: string, edition: string) => `${COURIER}/${COURIER} - ${day} - ${edition}.pdf`;
const taught: HandEditedIssue = { relativePath: courier('2025-11-08', 'Wissen'), issueDate: '2025-11-08', kind: 'supplement' };
const book = { id: 7, libraryId: 1, primaryFileId: 11, status: 'present', folderPath: `/library/${COURIER}` };
const file = {
  id: 11,
  bookId: 7,
  format: 'pdf',
  role: 'content',
  absolutePath: `/library/${taught.relativePath}`,
  relPath: taught.relativePath,
  sizeBytes: 10,
  durationSeconds: null,
  mediaOverlayAvailable: false,
  sortOrder: 0,
};

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(contentType: 'newspapers' | 'magazines' = 'newspapers') {
  const repo = {
    findBookById: vi.fn().mockResolvedValue(book),
    findBookFilesByBookId: vi.fn().mockResolvedValue([file]),
    findBookFilesByBookIds: vi.fn().mockResolvedValue([]),
    findLibrarySettings: vi.fn().mockResolvedValue({ metadataPrecedence: ['embedded'], regexMetadata: null, contentType }),
  };
  const metadata = { applyMagazineIssue: vi.fn().mockResolvedValue('unchanged') };
  const issues = {
    findHandEdited: vi.fn().mockResolvedValue([taught]),
    findSeriesIdsOfBook: vi.fn().mockResolvedValue([5]),
    findDetectedEditionsOfTitle: vi.fn().mockResolvedValue([]),
    findDetectedSixDigitDaysOfTitle: vi.fn().mockResolvedValue([]),
    findDetectedByPrimaryPaths: vi.fn().mockResolvedValue([]),
    setDetectedKind: vi.fn().mockResolvedValue(0),
  };
  const service = new ScannerService(
    repo as never,
    metadata as never,
    new ScanJobStore(),
    {} as never,
    {} as never,
    new SelfWriteRegistry(),
    {} as never,
    { evaluate: vi.fn() } as never,
    new LibraryOperationGate(),
    {} as never,
    undefined,
    undefined,
    undefined,
    issues as never,
  );
  const read = (libraryId = 1, type: 'newspapers' | 'magazines' = contentType) =>
    service.magazineNamingReader(libraryId, type).read('/library', courier('2025-11-09', 'Wissen'));
  return { service, repo, issues, metadata, read };
}

/** What a newspaper's titles learn from issues set by hand, as the scanner reads and follows it. */
describe("a newspaper library's hand edits in the scanner", () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  describe('kept for a short while', () => {
    it('are read once for the readers of a burst of file events, each library its own', async () => {
      const { issues, read } = setup();

      const [first, second] = [await read(), await read()];
      expect(first.naming.editionKinds).toEqual({ wissen: 'supplement' });
      expect(second.naming).toEqual(first.naming);
      expect(issues.findHandEdited).toHaveBeenCalledTimes(1);

      await read(2);
      expect(issues.findHandEdited).toHaveBeenCalledTimes(2);
      expect(issues.findHandEdited).toHaveBeenLastCalledWith(2);
    });

    it('are not read at all for a magazine library', async () => {
      const { issues, read } = setup('magazines');

      await expect(read()).resolves.toEqual({ naming: {}, decided: [] });
      expect(issues.findHandEdited).not.toHaveBeenCalled();
    });

    it('are read again once one was made, so the files that follow it and those added next learn from it', async () => {
      const { service, issues, read } = setup();
      await read();
      issues.findHandEdited.mockResolvedValue([taught, { ...taught, kind: 'special' }]);

      await expect(service.followHandEditedIssue(7)).resolves.toEqual({ reread: 0, continuing: false });

      expect(issues.findHandEdited).toHaveBeenCalledTimes(2);
      expect((await read()).naming.editionKinds).toEqual({ wissen: 'special' });
      expect(issues.findHandEdited).toHaveBeenCalledTimes(2);
    });

    it('are read as they are for an issue handed back to its file, and nothing of that read is kept', async () => {
      const { service, issues, read } = setup();
      await read();

      await expect(service.reapplyMagazineIssue(7)).resolves.toBe('unchanged');
      expect(issues.findHandEdited).toHaveBeenCalledTimes(2);

      await read();
      expect(issues.findHandEdited).toHaveBeenCalledTimes(3);
    });
  });

  describe("what a file's title has learned", () => {
    it('is given for a newspaper file, and nothing for a book elsewhere', async () => {
      const { service, repo } = setup();
      await expect(service.newspaperNamingProof(7)).resolves.toEqual({ editionKinds: { wissen: 'supplement' } });

      repo.findLibrarySettings.mockResolvedValue({ metadataPrecedence: ['embedded'], regexMetadata: null, contentType: 'magazines' });
      await expect(service.newspaperNamingProof(7)).resolves.toEqual({});

      repo.findBookById.mockResolvedValue(null);
      await expect(service.newspaperNamingProof(7)).resolves.toEqual({});
    });
  });

  describe('followed by the files of their title', () => {
    it('one pass at a time: a second edit waits for the first to be followed, then reads the hand edits as they are by then', async () => {
      const { service, issues } = setup();
      let release!: () => void;
      issues.findDetectedEditionsOfTitle.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve([]);
          }),
      );

      await expect(service.followHandEditedIssue(7, 5)).resolves.toEqual({ reread: 0, continuing: true });
      expect(service.isFollowingHandEdits(5)).toBe(true);

      const second = service.followHandEditedIssue(7);
      await settle();
      await settle();
      expect(issues.findHandEdited).toHaveBeenCalledTimes(1);
      expect(issues.findDetectedEditionsOfTitle).toHaveBeenCalledTimes(1);

      release();
      await expect(second).resolves.toEqual({ reread: 0, continuing: false });
      expect(issues.findHandEdited).toHaveBeenCalledTimes(2);
      expect(issues.findDetectedEditionsOfTitle).toHaveBeenCalledTimes(2);
      await settle();
      expect(service.isFollowingHandEdits(5)).toBe(false);
    });

    it('follows nothing, and says so, for a book outside a newspaper library', async () => {
      const { service, issues } = setup('magazines');

      await expect(service.followHandEditedIssue(7)).resolves.toEqual({ reread: 0, continuing: false });
      expect(issues.findSeriesIdsOfBook).not.toHaveBeenCalled();
      expect(service.isFollowingHandEdits(5)).toBe(false);
    });
  });
});
