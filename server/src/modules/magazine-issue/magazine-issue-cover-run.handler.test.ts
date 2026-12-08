import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { MagazineIssueCoverReading } from '@bookorbit/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RequestUser } from '../../common/types/request-user';
import type { BulkRunRow } from '../../db/schema';
import type { BulkRunHandlerRegistry } from '../bulk-runs/bulk-run-handler.registry';
import type { MagazineMetadataRepository } from '../magazine/magazine-metadata.repository';
import { MagazineIssueCoverRunHandler, PROVIDER_FAILURES_TO_STOP, type CoverRunState } from './magazine-issue-cover-run.handler';
import { coverReadingError, type MagazineIssueCoverService } from './magazine-issue-cover.service';
import type { MagazineIssueSuggestionRepository } from './magazine-issue-suggestion.repository';

const actor = { id: 4 } as RequestUser;
const run = { id: 'run-1', stats: {}, skipped: 0, failed: 0 } as unknown as BulkRunRow;
const dated: MagazineIssueCoverReading = {
  printed: { date: 'NOV/DEC 2020', number: null, volume: '22', kind: null },
  issue: {
    issueDate: '2020-11-01',
    precision: 'month',
    issueNumber: null,
    issueVolume: '22',
    kind: 'regular',
    label: 'November-December 2020 Vol. 22',
  },
};
const blank: MagazineIssueCoverReading = { printed: { date: null, number: null, volume: null, kind: null }, issue: null };

describe('MagazineIssueCoverRunHandler', () => {
  const covers = { read: vi.fn() };
  const suggestions = { exists: vi.fn(), save: vi.fn() };
  const magazineMetadata = { findByBookId: vi.fn() };
  const registry = { register: vi.fn() };
  let handler: MagazineIssueCoverRunHandler;
  let state: CoverRunState;

  function process(bookId = 28) {
    return handler.processItem(bookId, { run, actor, state });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    suggestions.exists.mockResolvedValue(false);
    magazineMetadata.findByBookId.mockResolvedValue({ issueDate: null });
    covers.read.mockResolvedValue(dated);
    handler = new MagazineIssueCoverRunHandler(
      registry as unknown as BulkRunHandlerRegistry,
      covers as unknown as MagazineIssueCoverService,
      suggestions as unknown as MagazineIssueSuggestionRepository,
      magazineMetadata as unknown as MagazineMetadataRepository,
    );
    state = { providerFailures: 0 };
  });

  it('keeps a reading that gave a date for review, and counts it as suggested', async () => {
    await expect(process()).resolves.toEqual({ outcome: 'succeeded', stats: { suggested: 1 } });
    expect(covers.read).toHaveBeenCalledWith(28, actor);
    expect(suggestions.save).toHaveBeenCalledWith(28, dated, 4);
  });

  it('keeps a reading that gave nothing too, so a later run does not pay to read the cover again', async () => {
    covers.read.mockResolvedValue(blank);

    await expect(process()).resolves.toEqual({ outcome: 'succeeded', stats: { nothing: 1 } });
    expect(suggestions.save).toHaveBeenCalledWith(28, blank, 4);
  });

  it('passes over issues read or dated since the run was queued, without reading their covers', async () => {
    suggestions.exists.mockResolvedValueOnce(true);
    await expect(process()).resolves.toEqual({ outcome: 'skipped', code: 'already-read' });

    magazineMetadata.findByBookId.mockResolvedValueOnce({ issueDate: '2020-11-01' });
    await expect(process()).resolves.toEqual({ outcome: 'skipped', code: 'already-dated' });

    expect(covers.read).not.toHaveBeenCalled();
  });

  it('stops the run when the feature is turned off or the budget is used up', async () => {
    covers.read.mockRejectedValueOnce(coverReadingError('COVER_READING_OFF', 'off'));
    await expect(process()).rejects.toMatchObject({ name: 'BulkRunStopped', code: 'ai-off' });

    covers.read.mockRejectedValueOnce(coverReadingError('COVER_READING_BUDGET', 'budget'));
    await expect(process()).rejects.toMatchObject({ name: 'BulkRunStopped', code: 'ai-budget' });
    expect(suggestions.save).not.toHaveBeenCalled();
  });

  it('skips issues without a cover, and issues gone or out of reach', async () => {
    covers.read.mockRejectedValueOnce(coverReadingError('COVER_READING_NO_COVER', 'none'));
    await expect(process()).resolves.toEqual({ outcome: 'skipped', code: 'no-cover' });

    covers.read.mockRejectedValueOnce(new NotFoundException('Book not found'));
    await expect(process()).resolves.toEqual({ outcome: 'skipped', code: 'unavailable-book' });

    covers.read.mockRejectedValueOnce(new BadRequestException('Only books in a magazine library have issue details'));
    await expect(process()).resolves.toEqual({ outcome: 'skipped', code: 'unavailable-book' });
  });

  it('records a cover the model declined as failed and goes on', async () => {
    covers.read.mockRejectedValueOnce(coverReadingError('COVER_READING_REFUSED', 'The model declined the cover'));

    await expect(process()).resolves.toEqual({ outcome: 'failed', code: 'refused', message: 'The model declined the cover' });
  });

  it('stops after the provider fails several covers in a row, and a reading in between starts the count again', async () => {
    const down = () => coverReadingError('COVER_READING_PROVIDER', 'The AI provider could not read the cover');
    covers.read.mockRejectedValueOnce(down());
    await expect(process()).resolves.toMatchObject({ outcome: 'failed', code: 'provider' });
    await expect(process()).resolves.toEqual({ outcome: 'succeeded', stats: { suggested: 1 } });

    for (let attempt = 1; attempt < PROVIDER_FAILURES_TO_STOP; attempt++) {
      covers.read.mockRejectedValueOnce(attempt === 1 ? coverReadingError('COVER_READING_TIMEOUT', 'slow') : down());
      await expect(process()).resolves.toMatchObject({ outcome: 'failed', code: 'provider' });
    }
    covers.read.mockRejectedValueOnce(down());
    await expect(process()).rejects.toMatchObject({ name: 'BulkRunStopped', code: 'ai-provider-down' });
  });

  it('lets any other error count as a failed item', async () => {
    covers.read.mockRejectedValueOnce(new Error('database gone'));

    await expect(process()).rejects.toThrow('database gone');
  });

  it('ends with what the run found', () => {
    expect(handler.doneEvent({ ...run, stats: { suggested: 5, nothing: 2 }, skipped: 1, failed: 3 })).toEqual({
      done: true,
      suggested: 5,
      nothing: 2,
      skipped: 1,
      failed: 3,
    });
  });
});
