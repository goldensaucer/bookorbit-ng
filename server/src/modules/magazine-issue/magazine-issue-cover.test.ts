import { describe, expect, it } from 'vitest';

import { coverTextFromReply, issueFromCoverText } from './magazine-issue-cover';

function read(date: string | null, number: string | null = null, volume: string | null = null, kind: string | null = null) {
  return issueFromCoverText({ date, number, volume, kind });
}

describe('coverTextFromReply', () => {
  it('trims what the model copied and reads blanks, "none" and overlong text as not printed', () => {
    expect(coverTextFromReply({ date: '  MARCH\n1991 ', number: 'none', volume: '', kind: 'x'.repeat(81) })).toEqual({
      date: 'MARCH 1991',
      number: null,
      volume: null,
      kind: null,
    });
    expect(coverTextFromReply('not json')).toEqual({ date: null, number: null, volume: null, kind: null });
  });
});

describe('issueFromCoverText', () => {
  it('reads a cover date at the precision it is printed', () => {
    expect(read('MARCH 1991')).toEqual({
      issueDate: '1991-03-01',
      precision: 'month',
      issueNumber: null,
      issueVolume: null,
      kind: 'regular',
      label: 'March 1991',
      issueEndDate: null,
      issueNumberEnd: null,
    });
    expect(read('June 12, 2024')).toMatchObject({ issueDate: '2024-06-12', precision: 'day' });
    expect(read('Summer 2021')).toMatchObject({ issueDate: '2021-06-01', precision: 'season' });
    expect(read('Week 23 2024')).toMatchObject({ issueDate: '2024-06-03', precision: 'week' });
  });

  it('reads a double issue printed with a slash as both its months', () => {
    expect(read('NOV/DEC 2020')).toMatchObject({
      issueDate: '2020-11-01',
      precision: 'month',
      issueEndDate: '2020-12-01',
      label: 'November-December 2020',
    });
    expect(read('June 2024', 'No. 7-8')).toMatchObject({ issueNumber: '7', issueNumberEnd: '8', label: 'June 2024 #7-8' });
  });

  it('takes numbers and volumes printed alone, or bare as the model gave them', () => {
    expect(read('September 2011', null, 'Volume 268')).toMatchObject({ issueDate: '2011-09-01', issueVolume: '268', issueNumber: null });
    expect(read('June 2024', '142')).toMatchObject({ issueDate: '2024-06-01', issueNumber: '142' });
    expect(read(null, 'Issue 1617')).toMatchObject({ issueDate: null, issueNumber: '1617' });
    expect(read(null, null, '22')).toMatchObject({ issueVolume: '22' });
  });

  it('reads kind words, and gives nothing for a cover with no date or number', () => {
    expect(read('2023', null, null, 'Annual')).toMatchObject({ issueDate: '2023-01-01', precision: 'year', kind: 'annual' });
    expect(read(null, null, null, 'Special Edition')).toBeNull();
    expect(read(null)).toBeNull();
  });
});
