import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { KeepAlive, defineComponent, h, nextTick, ref } from 'vue'
import { SETTLE_DELAY_MS, SETTLE_MAX_RETRIES, SETTLE_MIN_REST_MS, useSettledScanCards } from './useSettledScanCards'

function setup() {
  const libraryId = ref<number | null>(1)
  const enabled = ref(true)
  const shown = ref(true)
  const refresh = vi.fn<() => Promise<boolean>>(() => Promise.resolve(true))
  let settleSoon = () => {}
  const Page = defineComponent({
    setup() {
      settleSoon = useSettledScanCards({ libraryId, enabled, refresh }).settleSoon
      return () => h('div')
    },
  })
  const wrapper = mount(defineComponent({ render: () => h(KeepAlive, () => (shown.value ? h(Page) : null)) }))
  return { libraryId, enabled, shown, refresh, settleSoon: () => settleSoon(), wrapper }
}

describe('useSettledScanCards', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads the page once for a burst, then rests before the next read', async () => {
    const { refresh, settleSoon } = setup()

    settleSoon()
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS - 1)
    settleSoon()
    expect(refresh).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(refresh).toHaveBeenCalledTimes(1)

    settleSoon()
    await vi.advanceTimersByTimeAsync(SETTLE_MIN_REST_MS - 1)
    expect(refresh).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(refresh).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('reads once more for books that arrive during a read, and rests longer after a slow one', async () => {
    const { refresh, settleSoon } = setup()
    refresh.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(true), 2000)))

    settleSoon()
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS)
    settleSoon()
    settleSoon()
    await vi.advanceTimersByTimeAsync(2000)
    expect(refresh).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(17_999)
    expect(refresh).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('tries again after a read that failed or was cut short, at longer and longer intervals, and gives up in the end', async () => {
    const { refresh, settleSoon } = setup()
    refresh.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('offline'))

    settleSoon()
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS)
    await vi.advanceTimersByTimeAsync(SETTLE_MIN_REST_MS)
    expect(refresh).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(SETTLE_MIN_REST_MS * 2 - 1)
    expect(refresh).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(refresh).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(refresh).toHaveBeenCalledTimes(3)

    refresh.mockResolvedValue(false)
    settleSoon()
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(refresh).toHaveBeenCalledTimes(3 + 1 + SETTLE_MAX_RETRIES)
  })

  it('does not try again for a page that was left while it read', async () => {
    const { libraryId, refresh, settleSoon, wrapper } = setup()
    const fail = () => new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 100))
    refresh.mockImplementation(fail)
    settleSoon()
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS)
    libraryId.value = 2
    await vi.advanceTimersByTimeAsync(600_000)
    expect(refresh).toHaveBeenCalledTimes(1)

    settleSoon()
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS)
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('never reads a flat page, nor one turned flat while it waited', async () => {
    const { enabled, refresh, settleSoon } = setup()
    enabled.value = false
    settleSoon()
    await vi.advanceTimersByTimeAsync(60_000)

    enabled.value = true
    settleSoon()
    enabled.value = false
    await vi.advanceTimersByTimeAsync(60_000)
    expect(refresh).not.toHaveBeenCalled()
  })

  it('drops a read meant for the library that was left, and starts the next one without a rest', async () => {
    const { libraryId, refresh, settleSoon } = setup()
    settleSoon()
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS)
    settleSoon()
    libraryId.value = 2
    await nextTick()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(refresh).toHaveBeenCalledTimes(1)

    settleSoon()
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('waits while the page is out of sight and reads when it is back', async () => {
    const { shown, refresh, settleSoon } = setup()
    settleSoon()
    shown.value = false
    await nextTick()
    settleSoon()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(refresh).not.toHaveBeenCalled()

    shown.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(SETTLE_DELAY_MS)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('stops with the page', async () => {
    const { refresh, settleSoon, wrapper } = setup()
    settleSoon()
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(refresh).not.toHaveBeenCalled()
  })
})
