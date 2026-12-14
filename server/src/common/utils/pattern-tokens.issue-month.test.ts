import { DEFAULT_MAGAZINE_FILE_PATTERN, DEFAULT_NEWSPAPER_FILE_PATTERN, resolveUploadPath, type MagazineIssue } from '@bookorbit/types';

import { parseMagazinePath } from '../../modules/magazine/lib/magazine-issue-parser';
import { buildPatternTokens } from './pattern-tokens.utils';

function issue(overrides: Partial<MagazineIssue>): MagazineIssue {
  return { issueDate: null, precision: null, issueNumber: null, issueVolume: null, kind: 'regular', label: null, source: 'path', ...overrides };
}

function filed(pattern: string, seriesName: string, magazineIssue: MagazineIssue, seriesIndex?: string): string | null {
  const tokens = buildPatternTokens({ metadata: { seriesName, magazineIssue, seriesIndex }, originalStem: 'scan', format: 'pdf' });
  return resolveUploadPath(pattern, { ...tokens, ...(magazineIssue.issueDate ? { year: magazineIssue.issueDate.slice(0, 4) } : {}) }, 'pdf');
}

/** The month folder a newspaper library files its issues under. */
describe('the issueMonth pattern token', () => {
  const day = issue({ issueDate: '2025-11-08', precision: 'day', label: '8 November 2025' });
  const month = issue({ issueDate: '2026-11-01', precision: 'month', label: 'November 2026' });

  it('is the two-digit month of an issue dated to a day or a month', () => {
    const tokensOf = (magazineIssue: MagazineIssue) =>
      buildPatternTokens({ metadata: { seriesName: 'The Courier', magazineIssue }, originalStem: 'scan', format: 'pdf' });

    expect(tokensOf(day)['issueMonth']).toBe('11');
    expect(tokensOf(month)['issueMonth']).toBe('11');
    expect(tokensOf(issue({ issueDate: '2025-03-03', precision: 'day', label: '3 March 2025' }))['issueMonth']).toBe('03');
  });

  it('is left out where no one month holds the issue, or its number orders it', () => {
    const tokensOf = (magazineIssue: MagazineIssue, seriesIndex?: string) =>
      buildPatternTokens({ metadata: { seriesName: 'The Courier', magazineIssue, seriesIndex }, originalStem: 'scan', format: 'pdf' });

    expect(tokensOf(issue({ issueDate: '2025-01-01', precision: 'year', label: '2025' }))['issueMonth']).toBeUndefined();
    expect(tokensOf(issue({ issueDate: '2025-04-01', precision: 'quarter', label: 'Q2 2025' }))['issueMonth']).toBeUndefined();
    expect(tokensOf(issue({ issueDate: '2025-11-03', precision: 'week', label: 'Week 45, 2025' }))['issueMonth']).toBeUndefined();
    expect(tokensOf(issue({ issueNumber: '25', label: '#25' }), '25')['issueMonth']).toBeUndefined();
    expect(tokensOf(issue({}))['issueMonth']).toBeUndefined();
  });

  it('files a newspaper issue under its year and month, in a name that reads back as the same issue', () => {
    const path = filed(DEFAULT_NEWSPAPER_FILE_PATTERN, 'The Courier', day);

    expect(path).toBe('The Courier/2025/11/The Courier - 2025-11-08.pdf');
    expect(parseMagazinePath(path, {}, 'newspaper')).toMatchObject({
      magazineName: 'The Courier',
      issueDate: '2025-11-08',
      precision: 'day',
      label: '8 November 2025',
    });
  });

  it('files an issue dated to the month the same way, and an undated one under its title alone', () => {
    const monthly = filed(DEFAULT_NEWSPAPER_FILE_PATTERN, 'The Courier', month);

    expect(monthly).toBe('The Courier/2026/11/The Courier - 2026-11.pdf');
    expect(parseMagazinePath(monthly, {}, 'newspaper')).toMatchObject({ magazineName: 'The Courier', issueDate: '2026-11-01', precision: 'month' });
    expect(filed(DEFAULT_NEWSPAPER_FILE_PATTERN, 'The Courier', issue({}))).toBe('The Courier/The Courier - scan.pdf');
  });

  it('leaves the names a magazine library makes as they were', () => {
    expect(filed(DEFAULT_MAGAZINE_FILE_PATTERN, 'Wired', month)).toBe('Wired/2026/Wired - 2026-11.pdf');
  });
});
