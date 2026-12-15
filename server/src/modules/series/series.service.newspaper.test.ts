import { magazineIssueLabel, magazineIssueSortKey, NEWSPAPER_MONTH_PAGING_MIN_ISSUES, type IssueMonths } from '@bookorbit/types';

import { SeriesService } from './series.service';

function reqUser(id = 7) {
  return { id, isSuperuser: false, permissions: [], contentFilters: undefined } as any;
}

/** A newspaper's page: a long run lists one month at a time, and a daily's gaps follow the weekdays it comes out on. */
describe('SeriesService - newspapers', () => {
  const seriesRepo = {
    findDetail: vi.fn(),
    findBookIds: vi.fn(),
    findIssueYears: vi.fn(),
    findIssueMonths: vi.fn(),
    findIssueFacts: vi.fn(),
    listsAnyIssue: vi.fn(),
    hasNewspaperIssues: vi.fn(),
  };
  const bookReadService = { findCardsByBookIds: vi.fn(), attachCardGuides: vi.fn() };
  const libraryService = { findAccessibleLibraryIds: vi.fn() };
  const coverStore = { enrichCardFaces: vi.fn(), versionsFor: vi.fn() };
  const courier = { id: 8, name: 'The Courier', bookCount: 400, readCount: 0, authors: [], indices: [], newspaper: true };
  const longRun: IssueMonths = {
    months: [
      { year: 2024, month: 12, count: 31 },
      { year: 2025, month: 1, count: 0 },
      { year: 2025, month: 2, count: 28 },
      { year: 2025, month: 3, count: 80 },
    ],
    undated: 4,
  };

  const service = () =>
    new SeriesService(
      seriesRepo as any,
      bookReadService as any,
      libraryService as any,
      coverStore as any,
      {
        findMagazineSeriesIds: vi.fn().mockResolvedValue(new Set([8])),
      } as any,
    );

  beforeEach(() => {
    vi.resetAllMocks();
    libraryService.findAccessibleLibraryIds.mockResolvedValue([1, 2]);
    seriesRepo.findDetail.mockResolvedValue(courier);
    seriesRepo.findBookIds.mockResolvedValue({ bookIds: [], total: 143 });
    seriesRepo.findIssueMonths.mockResolvedValue(longRun);
    seriesRepo.hasNewspaperIssues.mockResolvedValue(true);
  });

  it('opens a long run on its latest month, with the months it holds and no year runs', async () => {
    const result = await service().findBooks(reqUser(), 8, { withIssueMonths: true, withIssueYears: true, collapseLinked: true });

    expect(result.issueMonths).toEqual(longRun);
    expect(result.issuePeriod).toBe('2025-03');
    expect(result.seriesInfo).toMatchObject({ isMagazine: true, isNewspaper: true });
    expect(result).not.toHaveProperty('issueYears');
    expect(seriesRepo.findIssueYears).not.toHaveBeenCalled();
    // The counts cover the whole run, and are read before the issues, so only the opening month is listed.
    expect(seriesRepo.findIssueMonths).toHaveBeenCalledTimes(1);
    expect(seriesRepo.findIssueMonths).toHaveBeenCalledWith(expect.not.objectContaining({ issuePeriod: expect.anything() }));
    expect(seriesRepo.findIssueMonths).toHaveBeenCalledWith(
      expect.objectContaining({ seriesId: 8, libraryIds: [1, 2], order: 'desc', collapseLinked: { userId: 7 } }),
    );
    expect(seriesRepo.findBookIds).toHaveBeenCalledTimes(1);
    expect(seriesRepo.findBookIds).toHaveBeenCalledWith(expect.objectContaining({ issuePeriod: '2025-03', page: 0, size: 50 }));
  });

  it('lists the opening month in a second read when the title was not known to be a newspaper beforehand', async () => {
    seriesRepo.hasNewspaperIssues.mockResolvedValue(false);

    const result = await service().findBooks(reqUser(), 8, { withIssueMonths: true });

    expect(result.issuePeriod).toBe('2025-03');
    expect(seriesRepo.findBookIds).toHaveBeenCalledTimes(2);
    expect(seriesRepo.findBookIds).toHaveBeenLastCalledWith(expect.objectContaining({ issuePeriod: '2025-03' }));
  });

  it('opens on the first month when the request lists oldest first, skipping months that hold nothing', async () => {
    seriesRepo.findIssueMonths.mockResolvedValue({ ...longRun, months: [{ year: 2024, month: 11, count: 0 }, ...longRun.months] });

    const result = await service().findBooks(reqUser(), 8, { withIssueMonths: true, order: 'asc' });

    expect(result.issuePeriod).toBe('2024-12');
  });

  it('lists the month a request names without reading the page twice', async () => {
    const result = await service().findBooks(reqUser(), 8, { withIssueMonths: true, issuePeriod: '2025-02' });

    expect(result).toMatchObject({ issuePeriod: '2025-02', issueMonths: longRun });
    expect(seriesRepo.findBookIds).toHaveBeenCalledTimes(1);
    expect(seriesRepo.findBookIds).toHaveBeenCalledWith(expect.objectContaining({ issuePeriod: '2025-02' }));
  });

  it('follows the named month on later pages, without counting the months again', async () => {
    const result = await service().findBooks(reqUser(), 8, { page: 1, withIssueMonths: true, issuePeriod: '2025-03' });

    expect(result.issuePeriod).toBe('2025-03');
    expect(result).not.toHaveProperty('issueMonths');
    expect(seriesRepo.findIssueMonths).not.toHaveBeenCalled();
    expect(seriesRepo.findBookIds).toHaveBeenCalledWith(expect.objectContaining({ issuePeriod: '2025-03', page: 1 }));
  });

  it('opens a run of undated issues alone on those', async () => {
    seriesRepo.findIssueMonths.mockResolvedValue({ months: [], undated: NEWSPAPER_MONTH_PAGING_MIN_ISSUES + 1 });

    const result = await service().findBooks(reqUser(), 8, { withIssueMonths: true });

    expect(result.issuePeriod).toBe('undated');
  });

  it('lists a short run whole, under its years, like a magazine', async () => {
    seriesRepo.findIssueMonths.mockResolvedValue({ months: [{ year: 2025, month: 3, count: NEWSPAPER_MONTH_PAGING_MIN_ISSUES - 1 }], undated: 1 });
    seriesRepo.findIssueYears.mockResolvedValue([2025, 2025]);

    const result = await service().findBooks(reqUser(), 8, { withIssueMonths: true, withIssueYears: true });

    expect(result).not.toHaveProperty('issueMonths');
    expect(result).not.toHaveProperty('issuePeriod');
    expect(result.issueYears).toEqual([{ year: 2025, start: 0, count: 2 }]);
    expect(result.seriesInfo.isNewspaper).toBe(true);
    expect(seriesRepo.findBookIds).toHaveBeenCalledTimes(1);
  });

  it('pages through the whole run for a client that does not ask for months', async () => {
    const result = await service().findBooks(reqUser(), 8, { withIssueYears: true });

    expect(result).not.toHaveProperty('issueMonths');
    expect(result).not.toHaveProperty('issuePeriod');
    expect(seriesRepo.findIssueMonths).not.toHaveBeenCalled();
    expect(seriesRepo.hasNewspaperIssues).not.toHaveBeenCalled();
    expect(seriesRepo.findBookIds).toHaveBeenCalledWith(expect.not.objectContaining({ issuePeriod: expect.anything() }));
  });

  it('never counts months for a magazine, however long, and does not call it a newspaper', async () => {
    seriesRepo.findDetail.mockResolvedValue({ ...courier, name: 'Wired', newspaper: undefined });
    seriesRepo.findIssueYears.mockResolvedValue([2026]);
    seriesRepo.hasNewspaperIssues.mockResolvedValue(false);

    const result = await service().findBooks(reqUser(), 8, { withIssueMonths: true, withIssueYears: true });

    expect(seriesRepo.findIssueMonths).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('issueMonths');
    expect(result.seriesInfo).not.toHaveProperty('isNewspaper');
    expect(result.issueYears).toEqual([{ year: 2026, start: 0, count: 1 }]);
  });

  it('counts the chapters of a series that lists a newspaper beside books of another library', async () => {
    const chapter = (seriesIndex: string, status: string | null) => ({ seriesIndex, unit: 'chapter', volumeIndex: null, status });
    const paper = (seriesIndex: string) => ({ seriesIndex, unit: null, volumeIndex: null, status: null });
    seriesRepo.findDetail.mockResolvedValue({
      ...courier,
      name: 'The Phoenix',
      bookCount: 5,
      readCount: 1,
      indices: ['1', '2', '4', '20251107', '20251108'],
      members: [chapter('1', 'read'), chapter('2', null), chapter('4', null), paper('20251107'), paper('20251108')],
    });

    const result = await service().findBooks(reqUser(), 8, {});

    expect(result.seriesInfo).toMatchObject({ unitCounts: { volume: 2, chapter: 3, issue: 0 }, chapterReadCount: 1, chapterGaps: [3] });
  });

  describe('findIssueGaps', () => {
    // A monthly with March missing: a gap by the magazine rules.
    const run = ['01', '02', '04', '05', '06', '07'].map((month) => {
      const facts = { issueDate: `2025-${month}-01`, precision: 'month' as const, issueNumber: null, issueVolume: null };
      return { ...facts, kind: 'regular' as const, label: magazineIssueLabel(facts), seriesIndex: magazineIssueSortKey(facts) };
    });

    it('reads a daily by the weekdays it comes out on, so its skipped Sundays are not missing issues', async () => {
      // Monday to Saturday for eight weeks from 2 June 2025, less Wednesday 25 June.
      const daily = Array.from({ length: 56 }, (_, index) => new Date(Date.UTC(2025, 5, 2 + index)))
        .filter((day) => day.getUTCDay() !== 0 && day.toISOString().slice(0, 10) !== '2025-06-25')
        .map((day) => {
          const facts = { issueDate: day.toISOString().slice(0, 10), precision: 'day' as const, issueNumber: null, issueVolume: null };
          return { ...facts, kind: 'regular' as const, label: magazineIssueLabel(facts), seriesIndex: magazineIssueSortKey(facts) };
        });
      seriesRepo.findIssueFacts.mockResolvedValue(daily.map((issue) => ({ ...issue, inNewspaperLibrary: true })));

      await expect(service().findIssueGaps(reqUser(), 8, {})).resolves.toEqual({
        issueGaps: { count: 1, gaps: [{ year: 2025, count: 1, firstLabel: '25 June 2025', lastLabel: '25 June 2025' }] },
      });
    });

    it('reads a monthly paper by the magazine rules', async () => {
      seriesRepo.findIssueFacts.mockResolvedValue(run.map((issue) => ({ ...issue, inNewspaperLibrary: true })));

      const result = await service().findIssueGaps(reqUser(), 8, {});

      expect(result.issueGaps).toMatchObject({ count: 1 });
    });

    it('answers null past the most issues the rules read', async () => {
      seriesRepo.findIssueFacts.mockResolvedValue(null);

      await expect(service().findIssueGaps(reqUser(), 8, {})).resolves.toEqual({ issueGaps: null });
    });

    describe('for someone who hides a library from the Series page', () => {
      const hidesTwo = { ...reqUser(), settings: { libraryVisibility: { hidden: { series: [2] } } } };
      const regular = () => run.map((issue) => ({ ...issue, inNewspaperLibrary: true }));

      it('reads the libraries the page shows, and no hidden one while those hold an issue of any kind', async () => {
        seriesRepo.findIssueFacts.mockResolvedValue([]);
        seriesRepo.listsAnyIssue.mockResolvedValue(true);

        await service().findIssueGaps(hidesTwo, 8, {});

        expect(seriesRepo.findIssueFacts).toHaveBeenCalledTimes(1);
        expect(seriesRepo.findIssueFacts).toHaveBeenCalledWith(expect.objectContaining({ libraryIds: [1] }), expect.any(Number));
        expect(seriesRepo.listsAnyIssue).toHaveBeenCalledWith(expect.objectContaining({ seriesId: 8, libraryIds: [1] }));
      });

      it('reads every library once the shown ones hold no issue at all, as its page lists them then', async () => {
        seriesRepo.findIssueFacts.mockResolvedValueOnce([]).mockResolvedValueOnce(regular());
        seriesRepo.listsAnyIssue.mockResolvedValue(false);

        const result = await service().findIssueGaps(hidesTwo, 8, {});

        expect(seriesRepo.findIssueFacts).toHaveBeenLastCalledWith(expect.objectContaining({ libraryIds: [1, 2] }), expect.any(Number));
        expect(result.issueGaps).toMatchObject({ count: 1 });
      });

      it('asks nothing more when the shown libraries gave regular issues', async () => {
        seriesRepo.findIssueFacts.mockResolvedValue(regular());

        await service().findIssueGaps(hidesTwo, 8, {});

        expect(seriesRepo.findIssueFacts).toHaveBeenCalledTimes(1);
        expect(seriesRepo.listsAnyIssue).not.toHaveBeenCalled();
      });
    });

    it('still works them out for a magazine', async () => {
      seriesRepo.findIssueFacts.mockResolvedValue(run.map((issue) => ({ ...issue, inNewspaperLibrary: false })));

      const result = await service().findIssueGaps(reqUser(), 8, {});

      expect(result.issueGaps).toMatchObject({ count: 1 });
    });
  });
});
