import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { axiosInstance } from '@/api/apiService'
import { lexicalStore } from '@/stores/store'
import TableView from '../TableView.vue'

vi.mock('@/api/authService', () => ({ checkJwtToken: vi.fn() }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))

function pendingResponse() {
  let resolve!: (value: { data: Record<string, unknown> }) => void
  const promise = new Promise<Parameters<typeof resolve>[0]>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

describe('table pagination state', () => {
  let wrapper: ReturnType<typeof mount>

  beforeEach(() => {
    setActivePinia(createPinia())
    const store = lexicalStore()
    store.selectedDatasets = ['test']
    vi.spyOn(store, 'getQuery').mockReturnValue('query')
  })

  afterEach(() => {
    wrapper?.unmount()
    vi.restoreAllMocks()
  })

  it('reuses statistics across page changes and fetches them for a new search', async () => {
    const responses = Array.from({ length: 7 }, pendingResponse)
    const get = vi.spyOn(axiosInstance, 'get')
    for (const response of responses) get.mockImplementationOnce(() => response.promise)
    wrapper = mount(TableView, {
      global: {
        stubs: { TablePagination: true, 'font-awesome-icon': true },
        mocks: { $t: (key: string) => key },
      },
    })
    const store = lexicalStore()
    store.setIsTableSearch(true)
    await nextTick()
    expect(get.mock.calls[0][1]?.params.paginationState).toBeUndefined()
    responses[0].resolve({ data: { hits: [] } })
    const statsState = { cursor: 'stats-state' }
    responses[1].resolve({
      data: { resourceOrder: {}, resourceHits: {}, total: 30, paginationState: statsState },
    })
    await flushPromises()

    store.tablePageRowStart = 10
    await nextTick()
    expect(get).toHaveBeenCalledTimes(3)
    expect(get.mock.calls[2][0]).toBe('/search')
    responses[2].resolve({ data: { hits: [], paginationState: 'search-state' } })
    await flushPromises()
    expect(store.tableResult.total).toBe(30)

    store.tablePageRowStart = 20
    await nextTick()
    expect(get).toHaveBeenCalledTimes(4)
    expect(get.mock.calls[3][0]).toBe('/search')
    responses[3].resolve({ data: { hits: [], paginationState: 'next-search-state' } })
    await flushPromises()

    store.tablePageSize = 50
    await nextTick()
    expect(get).toHaveBeenCalledTimes(5)
    expect(get.mock.calls[4][0]).toBe('/search')
    expect(get.mock.calls[4][1]?.params.size).toBe('50')
    responses[4].resolve({ data: { hits: [] } })
    await flushPromises()
    expect(store.tableResult.total).toBe(30)

    store.setIsTableSearch(true)
    await nextTick()
    expect(get).toHaveBeenCalledTimes(7)
    expect(get.mock.calls[5][1]?.params.paginationState).toBeUndefined()
    responses[5].resolve({ data: { hits: [] } })
    responses[6].resolve({
      data: { resourceOrder: {}, resourceHits: {}, total: 30, paginationState: 'fresh-state' },
    })
    await flushPromises()
  })
})
