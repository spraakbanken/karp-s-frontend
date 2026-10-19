import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { CanceledError } from 'axios'
import { axiosInstance } from '@/api/apiService'
import { lexicalStore } from '@/stores/store'
import StatisticsView from '../StatisticsView.vue'

vi.mock('@/api/authService', () => ({ checkJwtToken: vi.fn() }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))

function pendingResponse() {
  let resolve!: (value: { data: { headers: []; table: string[][]; total: number[] } }) => void
  let reject!: (error: Error) => void
  const promise = new Promise<Parameters<typeof resolve>[0]>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('statistics search cancellation', () => {
  let wrapper: ReturnType<typeof mount>

  beforeEach(() => {
    setActivePinia(createPinia())
    const store = lexicalStore()
    store.selectedDatasets = ['test']
    store.selectedCompileFields = ['entry_word']
    store.activeResultTab = 'statistics'
    vi.spyOn(store, 'getQuery').mockReturnValue('query')
  })

  afterEach(() => {
    wrapper?.unmount()
    vi.restoreAllMocks()
  })

  it.each(['cancelled', 'completed'])(
    'starts a replacement search and ignores an older request that is %s',
    async (outcome) => {
      const first = pendingResponse()
      const second = pendingResponse()
      const get = vi
        .spyOn(axiosInstance, 'get')
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise)
      wrapper = mount(StatisticsView, {
        global: { stubs: { 'font-awesome-icon': true } },
      })
      const store = lexicalStore()

      // The Search button uses this action for both the initial and repeated click.
      store.setIsSearch(true, true)
      await nextTick()
      const firstSignal = get.mock.calls[0][1]?.signal
      expect(store.isStatisticsSearch).toBe(false)
      expect(store.isStatisticsLoading).toBe(1)

      store.setIsSearch(true, true)
      await nextTick()
      expect(get).toHaveBeenCalledTimes(2)
      expect(firstSignal?.aborted).toBe(true)
      const currentController = store.abortController
      expect(currentController?.signal.aborted).toBe(false)

      if (outcome === 'cancelled') {
        first.reject(new CanceledError())
      } else {
        first.resolve({ data: { headers: [], table: [['old']], total: [1] } })
      }
      await flushPromises()
      expect(store.statisticsResult).toEqual([])
      expect(store.isStatisticsLoading).toBe(1)
      expect(store.abortController).toBe(currentController)

      second.resolve({ data: { headers: [], table: [['new']], total: [2] } })
      await flushPromises()
      expect(store.statisticsResult).toEqual([['new']])
      expect(store.statisticsTotals).toEqual([2])
      expect(store.isStatisticsLoading).toBe(0)
      expect(store.abortController).toBeNull()
    },
  )
})
