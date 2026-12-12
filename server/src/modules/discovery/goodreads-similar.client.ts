import { Injectable, Logger } from '@nestjs/common';

import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import type { DiscoverySimilarBook } from '../../db/schema';
import { fetchWithThrottle } from '../metadata-fetch/fetch-with-throttle';
import { ProviderThrottleError } from '../metadata-fetch/provider-throttle.error';
import { titleStem } from './lib/discovery-keys';
import { pickWorkId, type GoodreadsBookSummary, type WorkQuery } from './lib/goodreads-book-summary';
import { parseSimilarBooksPage } from './lib/goodreads-similar-parse';

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HTML_HEADERS: HeadersInit = {
  'user-agent': USER_AGENT,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
};
const JSON_HEADERS: HeadersInit = {
  'user-agent': USER_AGENT,
  accept: 'application/json,text/plain,*/*',
  'accept-language': 'en-US,en;q=0.9',
};
const REQUEST_TIMEOUT_MS = 15_000;
/** Goodreads is read slowly on purpose: a refresh is background work, and a burst invites a bot check. */
const MIN_REQUEST_INTERVAL_MS = 1_500;

export interface WorkLookupQuery extends WorkQuery {
  isbn: string | null;
}

/**
 * `blocked` is a bot check or a rate limit, which holds for every request until it clears, so the
 * caller should stop asking. `unavailable` is about this one request.
 */
export type GoodreadsAnswer<T> = { outcome: 'ok'; value: T } | { outcome: 'blocked' } | { outcome: 'unavailable' };

/**
 * Reads the two public Goodreads pages suggestions are built from: the search box's answers, to
 * find the work a book belongs to, and a work's "readers also enjoyed" page. Every reader's refresh
 * shares one pace, so several running at once ask no faster than one.
 */
@Injectable()
export class GoodreadsSimilarClient {
  private readonly logger = new Logger(GoodreadsSimilarClient.name);
  private nextRequestAt = 0;

  /** The work a book belongs to; a null value is an answer that names no such book. */
  async findWorkId(query: WorkLookupQuery, signal?: AbortSignal): Promise<GoodreadsAnswer<string | null>> {
    const searches: Array<{ text: string; byIsbn: boolean }> = [];
    if (query.isbn) searches.push({ text: query.isbn, byIsbn: true });
    searches.push({ text: query.title, byIsbn: false });
    if (query.author) searches.push({ text: `${query.title} ${query.author}`, byIsbn: false });
    // Goodreads files many books under the short title alone, and its search finds nothing for the long one.
    const stem = titleStem(query.title);
    if (stem && stem !== query.title.trim()) searches.push({ text: query.author ? `${stem} ${query.author}` : stem, byIsbn: false });

    let answered = false;
    for (const search of searches) {
      const hits = await this.search(search.text, signal);
      if (hits.outcome === 'blocked') return hits;
      if (hits.outcome === 'unavailable') continue;
      answered = true;
      const workId = pickWorkId(hits.value, query, search.byIsbn);
      if (workId) return { outcome: 'ok', value: workId };
    }
    return answered ? { outcome: 'ok', value: null } : { outcome: 'unavailable' };
  }

  async fetchSimilar(workId: string, signal?: AbortSignal): Promise<GoodreadsAnswer<DiscoverySimilarBook[]>> {
    const page = await this.request(`https://www.goodreads.com/book/similar/${encodeURIComponent(workId)}`, HTML_HEADERS, 'similar', workId, signal);
    if (page.outcome !== 'ok') return page;
    const html = await page.value.text();
    if (isBotCheck(page.value.status, html)) {
      this.logger.warn(`[discovery.goodreads] [fail] op=similar ref="${sanitizeLogValue(workId)}" errorClass=BotCheck - bot check served`);
      return { outcome: 'blocked' };
    }
    const books = parseSimilarBooksPage(html, workId);
    if (books === null) {
      this.logger.warn(`[discovery.goodreads] [fail] op=similar ref="${sanitizeLogValue(workId)}" errorClass=ParseError - page did not parse`);
      return { outcome: 'unavailable' };
    }
    return { outcome: 'ok', value: books };
  }

  private async search(text: string, signal?: AbortSignal): Promise<GoodreadsAnswer<GoodreadsBookSummary[]>> {
    const url = `https://www.goodreads.com/book/auto_complete?format=json&q=${encodeURIComponent(text)}`;
    const response = await this.request(url, JSON_HEADERS, 'search', text, signal);
    if (response.outcome !== 'ok') return response;
    try {
      const body: unknown = await response.value.json();
      return Array.isArray(body) ? { outcome: 'ok', value: body as GoodreadsBookSummary[] } : { outcome: 'unavailable' };
    } catch {
      return { outcome: 'unavailable' };
    }
  }

  private async request(
    url: string,
    headers: HeadersInit,
    op: 'search' | 'similar',
    ref: string,
    signal?: AbortSignal,
  ): Promise<GoodreadsAnswer<Response>> {
    await this.pace(signal);
    const startedAt = Date.now();
    const subject = `op=${op} ref="${sanitizeLogValue(ref).slice(0, 120)}"`;
    this.logger.debug(`[discovery.goodreads] [start] ${subject} - request started`);
    try {
      const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const response = await fetchWithThrottle(url, { headers, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      const durationMs = Date.now() - startedAt;
      if (response.status === 401 || response.status === 403 || response.status === 202) {
        this.logger.warn(`[discovery.goodreads] [fail] ${subject} durationMs=${durationMs} status=${response.status} errorClass=Blocked - blocked`);
        return { outcome: 'blocked' };
      }
      if (!response.ok) {
        this.logger.warn(
          `[discovery.goodreads] [fail] ${subject} durationMs=${durationMs} status=${response.status} errorClass=HttpError - non-ok response`,
        );
        return { outcome: 'unavailable' };
      }
      this.logger.debug(`[discovery.goodreads] [end] ${subject} durationMs=${durationMs} status=${response.status} - request completed`);
      return { outcome: 'ok', value: response };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      if (signal?.aborted) throw err;
      if (err instanceof ProviderThrottleError) {
        this.logger.warn(`[discovery.goodreads] [fail] ${subject} durationMs=${durationMs} errorClass=ProviderThrottleError - rate limited`);
        return { outcome: 'blocked' };
      }
      const errorClass = err instanceof Error ? err.constructor.name : 'UnknownError';
      const error = sanitizeLogValue(err instanceof Error ? err.message : String(err)).slice(0, 200);
      this.logger.warn(`[discovery.goodreads] [fail] ${subject} durationMs=${durationMs} errorClass=${errorClass} error="${error}" - request failed`);
      return { outcome: 'unavailable' };
    }
  }

  /** Reserves the next slot before waiting for it, so callers arriving together queue up rather than fire together. */
  private async pace(signal?: AbortSignal): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, this.nextRequestAt);
    this.nextRequestAt = at + MIN_REQUEST_INTERVAL_MS;
    if (at > now) await wait(at - now, signal);
    signal?.throwIfAborted();
  }
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

// AWS WAF answers with a script challenge in place of the page, sometimes under a 200.
function isBotCheck(status: number, html: string): boolean {
  return status === 202 || /awsWafCookieDomainList|AwsWafIntegration|id=["']challenge-container["']/.test(html);
}
