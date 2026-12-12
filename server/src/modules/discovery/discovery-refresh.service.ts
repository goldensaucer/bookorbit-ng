import { ConflictException, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { DISCOVERY_SEED_LIMIT, type DiscoveryRunOutcome, type DiscoveryRunPhase, type DiscoveryRunStatus } from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import { ProviderConfigService } from '../metadata-preferences/provider-config.service';
import { DiscoveryHardcoverShelfService } from './discovery-hardcover-shelf.service';
import { DiscoveryProfileService } from './discovery-profile.service';
import { DiscoveryRepository } from './discovery.repository';
import { GoodreadsSimilarClient } from './goodreads-similar.client';
import type { DiscoverySeed } from './lib/discovery-seeds';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A book Goodreads had no match for is asked about again after this long, in case it has been added. */
const LOOKUP_RETRY_MS = 30 * DAY_MS;
/** Reader lists drift slowly, so a stored one is read again only after this long. */
const LIST_MAX_AGE_MS = 90 * DAY_MS;

const IDLE: DiscoveryRunStatus = { running: false, phase: null, done: 0, total: 0 };

interface Run {
  status: DiscoveryRunStatus;
  abort: AbortController;
}

interface RunCounters {
  lookups: number;
  lists: number;
}

function olderThan(date: Date, ms: number): boolean {
  return Date.now() - date.getTime() > ms;
}

/**
 * Brings one reader's suggestions up to date in the background: their Hardcover shelves, then the
 * Goodreads work behind each finished book that shapes suggestions, then each work's reader list.
 *
 * Everything it reads is stored as it arrives, and a run only asks for what is missing or stale, so
 * a run cut short by a restart or a bot check loses nothing and the next one carries on from there.
 * One run per reader at a time; runs are not kept across a restart.
 */
@Injectable()
export class DiscoveryRefreshService implements OnModuleDestroy {
  private readonly logger = new Logger(DiscoveryRefreshService.name);
  private readonly runs = new Map<number, Run>();

  constructor(
    private readonly repo: DiscoveryRepository,
    private readonly profiles: DiscoveryProfileService,
    private readonly shelves: DiscoveryHardcoverShelfService,
    private readonly goodreads: GoodreadsSimilarClient,
    private readonly providerConfig: ProviderConfigService,
  ) {}

  onModuleDestroy(): void {
    for (const run of this.runs.values()) run.abort.abort();
  }

  status(userId: number): DiscoveryRunStatus {
    const run = this.runs.get(userId);
    return run ? { ...run.status } : IDLE;
  }

  /** Follows the server's Goodreads metadata provider: an administrator who turned it off wants no requests sent there. */
  async goodreadsEnabled(): Promise<boolean> {
    return (await this.providerConfig.getConfig()).goodreads.enabled;
  }

  /** Starts a refresh, or reports the one already running for this reader. */
  async start(user: RequestUser): Promise<DiscoveryRunStatus> {
    const running = this.runs.get(user.id);
    if (running) return { ...running.status };
    if (!(await this.goodreadsEnabled())) throw new ConflictException('Goodreads is turned off on this server');

    const run: Run = { status: { running: true, phase: 'shelves', done: 0, total: 0 }, abort: new AbortController() };
    this.runs.set(user.id, run);
    void this.execute(user, run);
    return { ...run.status };
  }

  private async execute(user: RequestUser, run: Run): Promise<void> {
    const startedAt = Date.now();
    const counters: RunCounters = { lookups: 0, lists: 0 };
    this.logger.log(`[discovery.refresh] [start] userId=${user.id} - refresh started`);

    try {
      await this.shelves.sync(user.id, run.abort.signal);
      const profile = await this.profiles.load(user);
      const seeds = profile.seeds.slice(0, DISCOVERY_SEED_LIMIT);
      let outcome: DiscoveryRunOutcome = await this.resolveWorks(seeds, run, counters);
      if (outcome === 'ok') outcome = await this.readLists(seeds, run, counters);
      await this.repo.saveUserState(user.id, outcome);
      this.logger.log(
        `[discovery.refresh] [end] userId=${user.id} durationMs=${Date.now() - startedAt} outcome=${outcome} seeds=${seeds.length} lookups=${counters.lookups} lists=${counters.lists} - refresh completed`,
      );
    } catch (err) {
      const errorClass = err instanceof Error ? err.constructor.name : 'UnknownError';
      const error = sanitizeLogValue(err instanceof Error ? err.message : String(err)).slice(0, 200);
      this.logger.error(
        `[discovery.refresh] [fail] userId=${user.id} durationMs=${Date.now() - startedAt} lookups=${counters.lookups} lists=${counters.lists} errorClass=${errorClass} error="${error}" - refresh failed`,
      );
      if (!run.abort.signal.aborted) await this.repo.saveUserState(user.id, 'failed').catch(() => undefined);
    } finally {
      this.runs.delete(user.id);
    }
  }

  private async resolveWorks(seeds: DiscoverySeed[], run: Run, counters: RunCounters): Promise<DiscoveryRunOutcome> {
    const known = new Map((await this.repo.findLookups(seeds.map((seed) => seed.key))).map((row) => [row.lookupKey, row]));
    const pending = seeds.filter((seed) => {
      const row = known.get(seed.key);
      return !row || (row.workId === null && olderThan(row.checkedAt, LOOKUP_RETRY_MS));
    });
    this.enter(run, 'lookups', pending.length);

    for (const seed of pending) {
      const answer = await this.goodreads.findWorkId({ title: seed.title, author: seed.author, isbn: seed.isbn }, run.abort.signal);
      if (answer.outcome === 'blocked') return 'blocked';
      if (answer.outcome === 'ok') {
        await this.repo.saveLookup(seed.key, answer.value);
        counters.lookups++;
      }
      run.status.done++;
    }
    return 'ok';
  }

  private async readLists(seeds: DiscoverySeed[], run: Run, counters: RunCounters): Promise<DiscoveryRunOutcome> {
    const lookups = await this.repo.findLookups(seeds.map((seed) => seed.key));
    const workIds = [...new Set(lookups.flatMap((row) => (row.workId ? [row.workId] : [])))];
    const stored = new Map((await this.repo.findSimilarLists(workIds)).map((row) => [row.workId, row]));
    const pending = workIds.filter((workId) => {
      const list = stored.get(workId);
      return !list || olderThan(list.fetchedAt, LIST_MAX_AGE_MS);
    });
    this.enter(run, 'lists', pending.length);

    for (const workId of pending) {
      const answer = await this.goodreads.fetchSimilar(workId, run.abort.signal);
      if (answer.outcome === 'blocked') return 'blocked';
      if (answer.outcome === 'ok') {
        await this.repo.saveSimilarList(workId, answer.value);
        counters.lists++;
      }
      run.status.done++;
    }
    return 'ok';
  }

  private enter(run: Run, phase: DiscoveryRunPhase, total: number): void {
    run.status = { running: true, phase, done: 0, total };
  }
}
