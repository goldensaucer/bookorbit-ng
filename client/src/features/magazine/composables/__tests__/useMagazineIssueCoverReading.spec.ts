import { effectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useMagazineIssueCoverReading } from '../useMagazineIssueCoverReading'

const mocks = vi.hoisted(() => ({
  api: vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>>(),
}))
vi.mock('@/lib/api', () => ({ api: mocks.api }))

const response = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value })
const READING = { printed: { date: 'MARCH 1991', number: null, volume: null, kind: null }, issue: null }

function setup() {
  const scope = effectScope()
  return { ...scope.run(() => useMagazineIssueCoverReading())!, scope }
}

describe('useMagazineIssueCoverReading', () => {
  beforeEach(() => {
    mocks.api.mockReset()
  })

  it('is available only when the server says it is on', async () => {
    mocks.api.mockResolvedValueOnce(response({ enabled: true })).mockRejectedValueOnce(new Error('offline'))
    const { available, checkAvailable } = setup()

    await checkAvailable()
    expect(mocks.api).toHaveBeenCalledWith('/api/v1/magazine-issues/cover-reading')
    expect(available.value).toBe(true)

    await checkAvailable()
    expect(available.value).toBe(false)
  })

  it("keeps the server's reason for a failure, and calls any other failure the provider's", async () => {
    mocks.api
      .mockResolvedValueOnce(response({ errorCode: 'COVER_READING_NO_COVER' }, 404))
      .mockResolvedValueOnce(response({ message: 'Too many requests' }, 429))
      .mockResolvedValueOnce(response(READING))
    const { failure, result, read } = setup()

    expect(await read(7)).toBeNull()
    expect(failure.value).toBe('COVER_READING_NO_COVER')
    await read(7)
    expect(failure.value).toBe('COVER_READING_PROVIDER')

    expect(await read(7)).toEqual(READING)
    expect(failure.value).toBeNull()
    expect(result.value).toEqual(READING)
  })

  it('cancels a reading nobody waits for any more', async () => {
    mocks.api.mockImplementationOnce(
      (_input, init) =>
        new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    )
    const { reading, failure, read, scope } = setup()

    const pending = read(7)
    expect(reading.value).toBe(true)
    scope.stop()
    await flushPromises()

    expect(await pending).toBeNull()
    expect(mocks.api.mock.calls[0]![1]!.signal!.aborted).toBe(true)
    expect(reading.value).toBe(false)
    expect(failure.value).toBeNull()
  })
})
