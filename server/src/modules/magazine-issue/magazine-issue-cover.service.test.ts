import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ForbiddenException, HttpException, Logger } from '@nestjs/common';
import sharp from 'sharp';

import { AI_FEATURES, type AiFeatureId } from '@bookorbit/types';

import type { RequestUser } from '../../common/types/request-user';
import type { AiClient } from '../ai/ai-client.service';
import { AiError, type AiRequest, type AiResult } from '../ai/ai-client.types';
import { defaultFeatureSettings, emptySlot, type AiFeatureConfiguration, type AiSettingsService } from '../ai/ai-settings.service';
import type { BookService } from '../book/book.service';
import { ISSUE_COVER_TIMEOUT_MS, MagazineIssueCoverService } from './magazine-issue-cover.service';
import type { MagazineIssueService } from './magazine-issue.service';

const user = { id: 7 } as RequestUser;
let dir: string;

async function coverFile(width: number, height: number): Promise<string> {
  const path = join(dir, `cover-${width}x${height}.jpg`);
  await writeFile(
    path,
    await sharp({ create: { width, height, channels: 3, background: '#887766' } })
      .jpeg()
      .toBuffer(),
  );
  return path;
}

function reply(json: unknown, finish: AiResult['finish'] = 'stop'): AiResult {
  return { text: JSON.stringify(json), json, finish, usage: { input: 900, output: 40 }, model: 'vision-model' };
}

function configuration(enabled: boolean, hasModel: boolean): AiFeatureConfiguration {
  const features = Object.fromEntries(AI_FEATURES.map((id: AiFeatureId) => [id, defaultFeatureSettings(id)])) as AiFeatureConfiguration['features'];
  features['issue-covers'] = { ...features['issue-covers'], enabled };
  const vision = hasModel ? { ...emptySlot(), connectionId: 1, model: 'vision-model' } : emptySlot();
  return { features, slots: { fast: emptySlot(), careful: emptySlot(), vision } };
}

function setup(cover: string | null = null) {
  const complete = vi.fn<(request: AiRequest) => Promise<AiResult>>();
  const featureConfiguration = vi.fn(() => Promise.resolve(configuration(true, true)));
  const getCoverPath = vi.fn(() => Promise.resolve(cover));
  const assertEditableIssue = vi.fn(() => Promise.resolve());
  const service = new MagazineIssueCoverService(
    { complete } as unknown as AiClient,
    { featureConfiguration } as unknown as AiSettingsService,
    { getCoverPath } as unknown as BookService,
    { assertEditableIssue } as unknown as MagazineIssueService,
  );
  return { service, complete, featureConfiguration, getCoverPath, assertEditableIssue };
}

async function readingError(promise: Promise<unknown>): Promise<{ status: number; errorCode?: string }> {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    return { status: error.getStatus(), errorCode: (error.getResponse() as { errorCode?: string }).errorCode };
  }
  throw new Error('expected the reading to fail');
}

describe('MagazineIssueCoverService', () => {
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'issue-cover-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("sends the issue's cover, scaled down, to the Vision model and reads what it copied with the issue parser", async () => {
    const { service, complete } = setup(await coverFile(2000, 3000));
    complete.mockResolvedValue(reply({ date: 'NOV/DEC 2020', number: null, volume: 'Vol. 22', kind: null }));

    const result = await service.read(41, user);

    expect(result).toEqual({
      printed: { date: 'NOV/DEC 2020', number: null, volume: 'Vol. 22', kind: null },
      issue: {
        issueDate: '2020-11-01',
        precision: 'month',
        issueNumber: null,
        issueVolume: '22',
        kind: 'regular',
        label: 'November-December 2020 Vol. 22',
        issueEndDate: '2020-12-01',
        issueNumberEnd: null,
      },
    });
    const request = complete.mock.calls[0]![0];
    expect(request).toMatchObject({ feature: 'issue-covers', slot: 'vision', userId: 7 });
    expect(request.images).toEqual([expect.objectContaining({ mediaType: 'image/jpeg', width: 1024, height: 1536 })]);
    expect(request.schema).toBeDefined();
  });

  it('answers a cover that prints no date or number with what it did print and no issue', async () => {
    const { service, complete } = setup(await coverFile(600, 800));
    complete.mockResolvedValue(reply({ date: null, number: null, volume: null, kind: 'Special Edition' }));

    await expect(service.read(41, user)).resolves.toEqual({
      printed: { date: null, number: null, volume: null, kind: 'Special Edition' },
      issue: null,
    });
  });

  it('checks the user may edit the issue before it spends anything', async () => {
    const { service, complete, assertEditableIssue, getCoverPath } = setup(await coverFile(600, 800));
    assertEditableIssue.mockRejectedValue(new ForbiddenException());

    await expect(service.read(41, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(getCoverPath).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('says it is off before it opens the cover', async () => {
    const { service, complete, featureConfiguration, getCoverPath } = setup(await coverFile(600, 800));
    featureConfiguration.mockResolvedValue(configuration(false, true));

    await expect(readingError(service.read(41, user))).resolves.toEqual({ status: 403, errorCode: 'COVER_READING_OFF' });
    expect(getCoverPath).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('says when the issue has no cover, or one that cannot be opened, without asking the model', async () => {
    const none = setup(null);
    await expect(readingError(none.service.read(41, user))).resolves.toEqual({ status: 404, errorCode: 'COVER_READING_NO_COVER' });

    const broken = join(dir, 'broken.jpg');
    await writeFile(broken, 'not an image');
    const unreadable = setup(broken);
    await expect(readingError(unreadable.service.read(41, user))).resolves.toEqual({ status: 404, errorCode: 'COVER_READING_NO_COVER' });
    expect(none.complete).not.toHaveBeenCalled();
    expect(unreadable.complete).not.toHaveBeenCalled();
  });

  it.each([
    ['off', 403, 'COVER_READING_OFF'],
    ['slot-empty', 403, 'COVER_READING_OFF'],
    ['budget', 403, 'COVER_READING_BUDGET'],
    ['provider-down', 502, 'COVER_READING_PROVIDER'],
  ] as const)('answers the AI error %s with %i %s', async (code, status, errorCode) => {
    const { service, complete } = setup(await coverFile(600, 800));
    complete.mockRejectedValue(new AiError(code, 'failed'));
    await expect(readingError(service.read(41, user))).resolves.toEqual({ status, errorCode });
  });

  it('says when the model declined the cover or took too long', async () => {
    const declined = setup(await coverFile(600, 800));
    declined.complete.mockResolvedValue(reply({}, 'refused'));
    await expect(readingError(declined.service.read(41, user))).resolves.toEqual({ status: 422, errorCode: 'COVER_READING_REFUSED' });

    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    const slow = setup(await coverFile(600, 800));
    slow.complete.mockRejectedValue(new AiError('cancelled', 'The request was cancelled'));
    await expect(readingError(slow.service.read(41, user))).resolves.toEqual({ status: 504, errorCode: 'COVER_READING_TIMEOUT' });
    expect(timeout).toHaveBeenCalledWith(ISSUE_COVER_TIMEOUT_MS);
  });

  it.each([
    { enabled: true, hasModel: true, expected: true },
    { enabled: false, hasModel: true, expected: false },
    { enabled: true, hasModel: false, expected: false },
  ])('is enabled=$expected when the feature is enabled=$enabled and the Vision slot hasModel=$hasModel', async ({ enabled, hasModel, expected }) => {
    const { service, featureConfiguration } = setup();
    featureConfiguration.mockResolvedValue(configuration(enabled, hasModel));
    await expect(service.status()).resolves.toEqual({ enabled: expected });
  });
});
