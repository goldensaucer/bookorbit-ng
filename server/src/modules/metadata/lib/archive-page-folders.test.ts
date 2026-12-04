vi.mock('node-unrar-js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node-unrar-js')>()),
  createExtractorFromFile: vi.fn(),
}));
vi.mock('../../../common/cbz-zip-reader', () => ({ readCbzZipIndex: vi.fn() }));
vi.mock('../../../common/comic-format-detect', () => ({ detectComicContainerFormat: vi.fn() }));

import { createExtractorFromFile, UnrarError } from 'node-unrar-js';

import { readCbzZipIndex } from '../../../common/cbz-zip-reader';
import { detectComicContainerFormat } from '../../../common/comic-format-detect';
import { readArchivePageFolders } from './archive-page-folders';

const mockCreateExtractor = createExtractorFromFile as MockedFunction<typeof createExtractorFromFile>;
const mockReadZipIndex = readCbzZipIndex as MockedFunction<typeof readCbzZipIndex>;
const mockDetectFormat = detectComicContainerFormat as MockedFunction<typeof detectComicContainerFormat>;

function rarListing(names: string[], failAfterList?: Error) {
  return {
    getFileList: () => ({
      fileHeaders: (function* () {
        for (const name of names) yield { name, flags: { directory: false } };
        if (failAfterList) throw failAfterList;
      })(),
    }),
  } as unknown as Awaited<ReturnType<typeof createExtractorFromFile>>;
}

function zipIndex(names: string[]) {
  return { entries: names.map((name) => ({ name })), comment: null } as unknown as Awaited<ReturnType<typeof readCbzZipIndex>>;
}

describe('readArchivePageFolders', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockDetectFormat.mockImplementation((_path, stored) => Promise.resolve(stored));
  });

  it('names the folder that holds the cover page of a RAR issue, past a credit page', async () => {
    mockCreateExtractor.mockResolvedValue(
      rarListing([
        'nintendo_power_022_-_1991_mar/001_a.jpg',
        'nintendo_power_022_-_1991_mar/-x-x-retromags-x-x-.jpg',
        'nintendo_power_022_-_1991_mar/000.jpg',
      ]),
    );

    await expect(readArchivePageFolders('/np/Volume 22.cbr', 'CBR')).resolves.toEqual(['nintendo_power_022_-_1991_mar']);
    expect(mockCreateExtractor).toHaveBeenCalledWith({ filepath: '/np/Volume 22.cbr' });
  });

  it('lists nested folders innermost first and ignores folders without pages', async () => {
    mockReadZipIndex.mockResolvedValue(zipIndex(['NP/', 'NP/notes/readme.txt', 'NP/1991/np_022_mar/000.jpg', 'NP/1991/np_022_mar/001.jpg']));

    await expect(readArchivePageFolders('/np/Volume 22.cbz', 'cbz')).resolves.toEqual(['np_022_mar', '1991', 'NP']);
  });

  it('reads a RAR named .cbz and a ZIP named .cbr by their contents', async () => {
    mockDetectFormat.mockResolvedValueOnce('cbz');
    mockReadZipIndex.mockResolvedValue(zipIndex(['np_001_-_1988_jul/000.jpg']));
    await expect(readArchivePageFolders('/np/Volume 01.cbr', 'cbr')).resolves.toEqual(['np_001_-_1988_jul']);
    expect(mockCreateExtractor).not.toHaveBeenCalled();
  });

  it('keeps the listing of a RAR that fails at its end-of-archive marker', async () => {
    mockCreateExtractor.mockResolvedValue(rarListing(['np_050_-_1993_jul/000.jpg'], new UnrarError('ERAR_BAD_DATA', 'bad data')));

    await expect(readArchivePageFolders('/np/Volume 50.cbr', 'cbr')).resolves.toEqual(['np_050_-_1993_jul']);
  });

  it('finds no folder for flat, unreadable or unsupported archives', async () => {
    mockReadZipIndex.mockResolvedValueOnce(zipIndex(['000.jpg', '001.jpg']));
    await expect(readArchivePageFolders('/flat.cbz', 'cbz')).resolves.toEqual([]);

    mockCreateExtractor.mockRejectedValueOnce(new Error('not a RAR archive'));
    await expect(readArchivePageFolders('/broken.cbr', 'cbr')).resolves.toEqual([]);

    await expect(readArchivePageFolders('/issue.cb7', 'cb7')).resolves.toEqual([]);
    await expect(readArchivePageFolders('/issue.pdf', 'pdf')).resolves.toEqual([]);
    expect(mockDetectFormat).toHaveBeenCalledTimes(2);
  });
});
