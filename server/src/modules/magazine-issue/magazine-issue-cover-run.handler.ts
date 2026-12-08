import { BadRequestException, ForbiddenException, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import type { MagazineIssueCoverReading } from '@bookorbit/types';

import type { BulkRunRow } from '../../db/schema';
import { BulkRunStopped } from '../bulk-runs/bulk-run-actor.service';
import type { BulkItemOutcome, BulkRunHandler, BulkRunItemContext } from '../bulk-runs/bulk-run-handler';
import { BulkRunHandlerRegistry } from '../bulk-runs/bulk-run-handler.registry';
import { MagazineMetadataRepository } from '../magazine/magazine-metadata.repository';
import { coverReadingErrorCode, MagazineIssueCoverService } from './magazine-issue-cover.service';
import { MagazineIssueSuggestionRepository } from './magazine-issue-suggestion.repository';

export const MAGAZINE_COVER_RUN_KIND = 'magazine-issue-covers' as const;

/** A provider that fails this many covers in a row is taken to be down, and the run stops. */
export const PROVIDER_FAILURES_TO_STOP = 3;

export interface CoverRunState {
  providerFailures: number;
}

/**
 * Reads the covers of undated issues one at a time and keeps each reading for review on the
 * magazine's page. Nothing about an issue changes here: a person accepts or dismisses each reading.
 * The run stops early when every item left would fail the same way: the feature turned off, the
 * budget used up, or the provider down.
 */
@Injectable()
export class MagazineIssueCoverRunHandler implements BulkRunHandler<CoverRunState>, OnModuleInit {
  readonly kind = MAGAZINE_COVER_RUN_KIND;

  constructor(
    private readonly registry: BulkRunHandlerRegistry,
    private readonly covers: MagazineIssueCoverService,
    private readonly suggestions: MagazineIssueSuggestionRepository,
    private readonly magazineMetadata: MagazineMetadataRepository,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  prepare(): Promise<{ state: CoverRunState }> {
    return Promise.resolve({ state: { providerFailures: 0 } });
  }

  async processItem(bookId: number, { actor, state }: BulkRunItemContext<CoverRunState>): Promise<BulkItemOutcome> {
    if (await this.suggestions.exists(bookId)) return { outcome: 'skipped', code: 'already-read' };
    if ((await this.magazineMetadata.findByBookId(bookId))?.issueDate) return { outcome: 'skipped', code: 'already-dated' };

    let reading: MagazineIssueCoverReading;
    try {
      reading = await this.covers.read(bookId, actor);
    } catch (error) {
      return this.failure(error, state);
    }
    state.providerFailures = 0;
    await this.suggestions.save(bookId, reading, actor.id);
    return { outcome: 'succeeded', stats: reading.issue ? { suggested: 1 } : { nothing: 1 } };
  }

  async finish(): Promise<void> {}

  doneEvent(run: BulkRunRow): object {
    return { done: true, suggested: run.stats.suggested ?? 0, nothing: run.stats.nothing ?? 0, skipped: run.skipped, failed: run.failed };
  }

  private failure(error: unknown, state: CoverRunState): BulkItemOutcome {
    const message = error instanceof Error ? error.message : String(error);
    switch (coverReadingErrorCode(error)) {
      case 'COVER_READING_OFF':
        throw new BulkRunStopped('ai-off');
      case 'COVER_READING_BUDGET':
        throw new BulkRunStopped('ai-budget');
      case 'COVER_READING_NO_COVER':
        return { outcome: 'skipped', code: 'no-cover' };
      case 'COVER_READING_REFUSED':
        return { outcome: 'failed', code: 'refused', message };
      case 'COVER_READING_TIMEOUT':
      case 'COVER_READING_PROVIDER':
        state.providerFailures += 1;
        if (state.providerFailures >= PROVIDER_FAILURES_TO_STOP) throw new BulkRunStopped('ai-provider-down');
        return { outcome: 'failed', code: 'provider', message };
      case null:
        break;
    }
    // Gone, out of reach, or moved out of a magazine library since the run started.
    if (error instanceof NotFoundException || error instanceof ForbiddenException || error instanceof BadRequestException) {
      return { outcome: 'skipped', code: 'unavailable-book' };
    }
    throw error;
  }
}
