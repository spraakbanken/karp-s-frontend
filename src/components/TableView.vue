<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { lexicalStore } from '@/stores/store'
import { useI18n } from 'vue-i18n'

import { groupBy } from 'es-toolkit'

import { checkJwtToken } from '@/api/authService'

import {
  ROW_SHOW_COMPACT_DEFAULT,
  SORT_ORDER_ASCENDING,
  SORT_ORDER_DESCENDING,
} from '@/utils/constants'
import {
  type DatasetEntry,
  type Entry,
  type EntryS,
  type FieldConfig,
  entryWordField,
} from '@/types/datasetConfig'
import { getTableData, getTableSearchParams, getTableStats } from '@/api/apiService'
import TableRowCompact from '@/components/TableRowCompact.vue'
import ColVisDropDown from './ColVisDropDown.vue'
import ColVisGlobalDropDown from './ColVisGlobalDropDown.vue'
import TablePagination from './TablePagination.vue'

const { t } = useI18n()

const lexicalStorage = lexicalStore()

// result

/*
const tableResult = ref<DatasetResult>({
  hits: [],
  resourceHits: {},
  resourceOrder: {},
  total: 0,
})
*/

//const tableResult = ref<DatasetResult>(lexicalStorage.tableResult)

// open window at url link for given resourceId (ds)
const clickResourceInfo = (ds: string) => {
  const url = lexicalStorage.currentConfig.resources.find((x) => x.resourceId === ds)
  if (url !== undefined) {
    window.open(url.link, '_blank')
  }
}

const tableResult = computed({
  get: () => lexicalStorage.tableResult,
  set: (value) => (lexicalStorage.tableResult = value),
})

// currentResult as returned from groupBy()
const tableResultGrp = ref<Record<string, { entry: Entry; resourceId: string }[]>>({})
// with rows sorted and put in (ordered) array
const tableResultGrpSorted = ref<Record<string, { entry: EntryS[]; resourceId: string }[]>>({})

const currentCommonFields = computed(() => lexicalStorage.currentCommonFields)

// sort column
const sortField = ref(lexicalStorage.tableSortField)

// always show expanded rows (no "View more" button)
const showCompact = ref(ROW_SHOW_COMPACT_DEFAULT)

const tableContainerRef = ref<HTMLElement | null>(null)

// pages

const currentPageRowStart = computed({
  get: () => lexicalStorage.tablePageRowStart,
  set: (value) => (lexicalStorage.tablePageRowStart = value),
})

const currentPageSize = computed({
  get: () => lexicalStorage.tablePageSize,
  set: (value) => (lexicalStorage.tablePageSize = value),
})

watch(
  () => currentPageRowStart.value,
  () => {
    //lexicalStorage.pageStart = currentPage.value
    //console.log('WATCH currentPageStart.value', currentPageRowStart.value)
    fetchData(true)
  },
)

watch(
  () => currentPageSize.value,
  () => {
    lexicalStorage.tablePageSize = currentPageSize.value
    fetchData(false, true)
  },
)

// sort column selection

const doSort = (field: string, sortOrder: string) => {
  sortField.value = field
  lexicalStorage.tableSortField = field
  lexicalStorage.tableSortOrder = sortOrder
  fetchData()
}

const errorMessage = ref('')
let paginationState: unknown = undefined
let paginationStateFromSearch = false
let tableStatsLoaded = false
let paginationSearchKey = ''

const fetchData = async (pageChange = false, reuseStats = pageChange) => {
  lexicalStorage.abortController?.abort()
  lexicalStorage.resetIsTableLoading()
  checkJwtToken()

  const previousResult = tableResult.value
  lexicalStorage.setIsTableData(false)
  tableResult.value = reuseStats
    ? { ...previousResult, hits: [] }
    : { hits: [], resourceHits: {}, resourceOrder: {}, total: 0 }
  if (!reuseStats) {
    tableStatsLoaded = false
  }
  errorMessage.value = ''
  if (lexicalStorage.selectedDatasets.length === 0) {
    return
  }

  const controller = new AbortController()
  lexicalStorage.abortController = controller
  const params = getTableSearchParams(currentPageRowStart.value, currentPageSize.value)

  // reset paginationState if search parameters have changed
  const searchKey = JSON.stringify([params.resources, params.q, params.sort, params.size])
  if (paginationSearchKey !== searchKey) {
    paginationState = undefined
    paginationStateFromSearch = false
    paginationSearchKey = searchKey
  }

  const searchParams: Record<string, unknown> = { ...params }
  if (pageChange && paginationState != null) {
    searchParams.paginationState = paginationState
  }
  const isCurrent = () =>
    lexicalStorage.abortController === controller && !controller.signal.aborted
  lexicalStorage.incIsTableLoading()

  const searchTask = getTableData(searchParams, controller.signal)
    .then((data) => {
      if (!isCurrent()) {
        return
      }
      if (data.paginationState != null) {
        paginationState = data.paginationState
        paginationStateFromSearch = true
      }
      tableResult.value = { ...tableResult.value, hits: data.hits }
      groupData()
      lexicalStorage.setIsTableData(data.hits.length > 0)
    })
    .catch((error) => {
      if (isCurrent()) {
        errorMessage.value = t('error.fetching.data') + ' (' + error + ')'
      }
    })
    .finally(() => {
      if (isCurrent()) {
        lexicalStorage.resetIsTableLoading()
      }
    })

  const statsTask =
    reuseStats && tableStatsLoaded
      ? Promise.resolve()
      : getTableStats(params, controller.signal)
          .then((stats) => {
            if (!isCurrent()) {
              return
            }
            if (!paginationStateFromSearch && stats.paginationState != null) {
              paginationState = stats.paginationState
            }
            tableStatsLoaded = true
            tableResult.value = {
              ...tableResult.value,
              resourceOrder: stats.resourceOrder,
              resourceHits: stats.resourceHits,
              total: stats.total,
            }
          })
          .catch((error) => {
            if (isCurrent()) {
              errorMessage.value = t('error.fetching.data') + ' (' + error + ')'
            }
          })

  await Promise.all([searchTask, statsTask])
  if (lexicalStorage.abortController === controller) {
    lexicalStorage.abortController = null
  }
}

// group fetched result on dataset, and sort columns according to config column order
const groupData = () => {
  tableResultGrp.value = groupBy(tableResult.value.hits, (item) => item.resourceId)
  tableResultGrpSorted.value = {}
  //console.log('fetchdata() - after getTableData()', data, currentResultGrp.value)

  // sort columns based on config
  // transform key,value-pairs to (ordered) array of key,value-pairs
  for (const resId in tableResultGrp.value) {
    // original
    const dataset_unsorted: DatasetEntry[] = tableResultGrp.value[resId]
    // with sorted rows
    tableResultGrpSorted.value[resId] = []

    // we will fill the first column with the value of the entryword
    const resIndex = lexicalStorage.currentConfig.resources.findIndex(
      (item) => item.resourceId === resId,
    )
    const entryWord = lexicalStorage.currentConfig.resources[resIndex].entryWord.field

    // for each unsorted row
    for (let i = 0; i < dataset_unsorted.length; i++) {
      // unsorted row
      const e0: Entry = dataset_unsorted[i].entry
      // fields in correct order
      const fieldsFromConfig: FieldConfig[] =
        lexicalStorage.fieldsInDatasets[dataset_unsorted[i].resourceId]
      // sorted row
      const e1: EntryS[] = []

      // add entryword as first column
      e1.push({ name: entryWordField, value: e0[entryWord] })

      // loop over config, when field is found, add value to new row/array
      for (const key in fieldsFromConfig) {
        //console.log('ORDERS:', key, fieldsFromConfig[key].name, e0[fieldsFromConfig[key].name])
        if (fieldsFromConfig[key].name !== entryWordField) {
          e1.push({ name: fieldsFromConfig[key].name, value: e0[fieldsFromConfig[key].name] })
        }
      }
      // add new row/array to sorted result
      tableResultGrpSorted.value[resId].push({ entry: e1, resourceId: resId })
    }
  }
}

watch(
  () => lexicalStorage.isTableData,
  (newIsData) => {
    if (!newIsData) {
      tableResult.value = { hits: [], resourceHits: {}, resourceOrder: {}, total: 0 }
      //currentValues.value = []
    }
  },
  { flush: 'sync' },
)

watch(
  () => lexicalStorage.selectedDatasets,
  (newDatasets) => {
    //console.log('WATCH TableView: selectedDatasets', lexicalStorage.selectedDatasets)
    if (newDatasets.length === 0) {
      paginationState = undefined
      paginationStateFromSearch = false
      tableStatsLoaded = false
      //paginationSearchKey = ''
      lexicalStorage.abortController?.abort()
      lexicalStorage.resetIsTableLoading()
      lexicalStorage.setIsTableData(false)
      tableResult.value = { hits: [], resourceHits: {}, resourceOrder: {}, total: 0 }
      //currentValues.value = []
    } else if (newDatasets.length === 1) {
      showCompact.value = false
    }
    // set all column visibility to primary, secondary fields will not be visible
    /*
    for (const ds of lexicalStorage.selectedDatasets) {
      const res = lexicalStorage.currentConfig.resources.find((item) => item.resourceId === ds)
      if (res !== undefined) {
        for (const fi of res.fields) {
          const colfi = lexicalStorage.columnVis[ds].find((item) => item.columnField === fi.name)
          if (colfi !== undefined) {
            colfi.vis = fi.primary
          }
        }
      }
    }
    */
  },
)

const currentTab = ref(lexicalStorage.activeResultTab)

watch(
  () => currentTab.value,
  () => {
    // if switching from statistics, cancel any running statistics queries
    if (lexicalStorage.isTableSearch) {
      if (lexicalStorage.abortController !== null) {
        lexicalStorage.abortController.abort()
      }
      lexicalStorage.resetIsTableLoading()
    }
    groupData()
  },
  { immediate: true },
)

watch(
  () => lexicalStorage.isTableSearch,
  () => {
    if (lexicalStorage.isTableSearch) {
      lexicalStorage.setIsTableSearch(false)
      paginationState = undefined
      paginationStateFromSearch = false
      //paginationSearchKey = ''
      fetchData()
    }
  },
  { immediate: true },
)

const picsbar = (ds: string) => {
  // ds = name of dataset
  // look up ds in currentResult.resourceHits
  // add count until found
  // so we should go to page: count / itemsPerPage.value
  let hitCount: number = 0
  for (const index in tableResult.value.resourceOrder) {
    if (tableResult.value.resourceOrder[index] === ds) {
      break
    } else {
      hitCount += tableResult.value.resourceHits[tableResult.value.resourceOrder[index]]
    }
  }
  currentPageRowStart.value = hitCount
}

// return fraction of total picsbar
const picsbarFractionTotalClass = (ds: string) => {
  // ds = name of dataset
  // look up ds in currentResult.resourceHits
  // add count until found
  // so we should go to page: count / itemsPerPage.value
  let hitCount: number = 0
  for (const index in tableResult.value.resourceOrder) {
    if (tableResult.value.resourceOrder[index] === ds) {
      break
    } else {
      hitCount += tableResult.value.resourceHits[tableResult.value.resourceOrder[index]]
    }
  }
  const fraction = hitCount / tableResult.value.total
  return {
    'picsbar-tooltiptext-r': fraction < 0.25,
    'picsbar-tooltiptext-l': fraction > 0.75,
    'picsbar-tooltiptext': fraction >= 0.25 && fraction <= 0.75,
  }
}
</script>

<template>
  <div class="table-wrapper">
    <p v-if="lexicalStorage.isTableLoading" class="message-big">
      {{ $t('message.loading') }}
    </p>
    <p v-if="errorMessage != ''" class="message-error">
      {{ errorMessage }}
    </p>
    <p
      v-if="
        !lexicalStorage.isTableData && !lexicalStorage.isStart && !lexicalStorage.isTableLoading
      "
      class="message-big"
    >
      {{ $t('error.nodata') }}
    </p>

    <!-- show no datasets -->
    <!--  <p v-if="lexicalStorage.selectedDatasets.length == 0">
      {{ $t('message.nodatasetselected') }}
    </p>
    -->

    <!-- show table -->
    <div v-if="lexicalStorage.isTableData">
      <!-- picsbar -->
      <div class="picsbar-container">
        <div class="picsbar-label">
          <span>{{ $t('table.picsbar.label') }}:</span>
        </div>
        <div class="picsbar-wrapper">
          <table class="picsbar">
            <tbody>
              <tr>
                <template v-for="(value, key) in tableResult.resourceOrder" :key="key">
                  <td
                    v-if="tableResult.resourceHits[value] > 0"
                    class="picsbar-tooltip"
                    :style="{
                      width: 100 * (tableResult.resourceHits[value] / tableResult.total) + '%',
                    }"
                    @click="picsbar(value)"
                  >
                    <div class="picsbar-label-container">
                      <span class="picsbar-cell-label">
                        {{ lexicalStorage.datasetLabels[value] }}
                      </span>
                    </div>
                    <span :class="picsbarFractionTotalClass(value)"
                      >{{ lexicalStorage.datasetLabels[value] }}:
                      {{ tableResult.resourceHits[value] }}</span
                    >
                  </td>
                </template>
              </tr>
            </tbody>
          </table>
          <!-- picsbar position indicator -->
          <table v-if="tableResult.total > 0" class="picsbar-pos">
            <tbody>
              <tr>
                <template v-if="currentPageRowStart > 0">
                  <td
                    :style="{ width: 100 * (currentPageRowStart / tableResult.total) + '%' }"
                  ></td>
                </template>
                <td
                  :style="{
                    width: Math.max(0.25, 100 * (currentPageSize / tableResult.total)) + '%',
                  }"
                  style="background-color: var(--sb-orange)"
                ></td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="info-control">
        <!-- show all cells expanded -->
        <label for="showCompact">
          <input type="checkbox" id="showCompact" value="true" v-model="showCompact" />
          {{ $t('table.show.compact') }}
        </label>
        <ColVisGlobalDropDown />
      </div>
      <TablePagination
        v-if="tableResult.total > 0"
        :tableResultTotal="tableResult.total"
        :paginationId="'paginationTop'"
      ></TablePagination>
      <!-- tables -->
      <div class="table-container" ref="tableContainerRef">
        <template v-for="(item, ds, index) in tableResultGrpSorted" :key="index">
          <table v-if="item.length > 0" class="fancy-table">
            <tbody>
              <!-- show dataset name -->
              <tr>
                <td colspan="100%" class="dataset-label">
                  {{ lexicalStorage.datasetLabels[ds] }}
                  <button class="button" @click="clickResourceInfo(ds)">Info</button>
                  <!-- breaks, TODO -->
                  <span class="hits">
                    {{ tableResult.resourceHits[ds] }}
                    {{
                      tableResult.resourceHits[ds] > 1
                        ? $t('table.total.hits')
                        : $t('table.total.hit')
                    }}
                  </span>

                  <ColVisDropDown :resourceId="ds" :table-container="tableContainerRef" />
                  <span v-for="(value, i) in item[0].entry" :key="i"> </span>
                </td>
              </tr>
              <!-- if at least one column is visible -->
              <template
                v-if="
                  lexicalStorage.columnVis[ds].reduce((count, item) => {
                    return item.vis ? count + 1 : count
                  }, 0) > 0
                "
              >
                <!-- column names -->
                <tr>
                  <!-- empty cell for expand_more/less -->
                  <th
                    v-if="showCompact"
                    class="header-compile"
                    :aria-label="$t('aria.expand.row')"
                  ></th>
                  <template v-for="(value, key) in item[0].entry">
                    <th
                      v-if="
                        lexicalStorage.columnVis[ds].find((f) => f.columnField === value.name)?.vis
                      "
                      :key="key"
                      :class="{
                        'header-list': lexicalStorage.isList(value.name),
                        'header-compile': value.name == entryWordField,
                      }"
                    >
                      <div class="header-content">
                        <span
                          :class="{
                            'header-list-text': lexicalStorage.isList(value.name),
                          }"
                          >{{ lexicalStorage.localizeField(value.name) }}

                          <template v-if="value.name == entryWordField">
                            {{
                              '(' +
                              lexicalStorage.localizeField(
                                lexicalStorage.currentConfig.resources.find(
                                  (i) => i.resourceId === item[0]['resourceId'],
                                )?.entryWord.field!,
                              ) +
                              ')'
                            }}
                          </template>
                        </span>
                        <template v-if="currentCommonFields.find((obj) => obj.name === value.name)">
                          <span class="header-sortable">
                            <span
                              @click="
                                doSort(
                                  value.name,
                                  lexicalStorage.tableSortOrder === SORT_ORDER_ASCENDING
                                    ? SORT_ORDER_DESCENDING
                                    : SORT_ORDER_ASCENDING,
                                )
                              "
                              :class="{
                                'header-sortable-selected':
                                  lexicalStorage.tableSortField == value.name,
                              }"
                            >
                              <font-awesome-icon
                                :icon="[
                                  'fas',
                                  lexicalStorage.tableSortOrder == SORT_ORDER_DESCENDING
                                    ? 'chevron-up'
                                    : 'chevron-down',
                                ]"
                              />
                            </span>
                          </span>
                        </template>
                      </div>
                    </th>
                  </template>
                </tr>

                <!-- show dataset entries -->
                <TableRowCompact
                  v-for="(value1, key) in item"
                  :key="key"
                  :value1="value1"
                  :fa="lexicalStorage.columnVis[ds]"
                  :show-compact="showCompact"
                />
              </template>
            </tbody>
          </table>
        </template>
      </div>
      <!-- pagination -->
      <TablePagination
        v-if="tableResult.total > 0"
        :tableResultTotal="tableResult.total"
        :paginationId="'paginationBottom'"
      ></TablePagination>
    </div>
  </div>
</template>

<style src="@/assets/table.css" scoped></style>

<style scoped>
.table-wrapper {
  padding: 0.5rem;
}

.table-container {
  margin-bottom: 0rem;
  overflow-x: scroll;
  width: 100%;
}

.table-container-dropdown-open {
  overflow: visible;
}

.fancy-table {
  /* overflow-x: scroll; */
}

.graph-parameter {
  margin-top: 0.5rem;
  margin-left: 0.5rem;
}

.tabs {
  display: flex;
  justify-content: flex-start;
  margin-bottom: 0rem;
  /*border-bottom: 2px solid var(--border-color);*/
  padding-left: 1rem;
  padding-top: 0.5rem;
  background-color: var(--color-background-alt);
  height: 2.5rem;
}

.tabs button {
  padding: 0.5rem 1rem;
  margin: 0;
  border: none;
  border: 1px solid white;
  border-bottom: none;
  color: var(--color-text);
  background-color: var(--color-background-alt2);
  cursor: pointer;
  border-top-left-radius: 8px;
  border-top-right-radius: 8px;
  font-size: var(--font-size);
  font-weight: bold;
  transition:
    background-color 0.3s,
    color 0.3s;
}

.tabs button.active {
  font-weight: bold;
  background-color: var(--color-background-alt);
}

/* picsbar */

.picsbar-container {
  display: flex;
  align-items: center;
}

.picsbar-label {
  margin-right: 0.5rem;
  font-weight: bold;
}

.picsbar-wrapper {
  border: 1px solid var(--color-border);

  flex: 1;
}

.picsbar {
  table-layout: fixed;
  margin: 0;
  border-color: var(--color-border);
  border-spacing: 0;
  width: 100%;
}

.picsbar tr {
  height: 24px;
}

.picsbar td {
  border: none; /*1px solid var(--color-border);*/
  max-height: 16px;
  text-align: center;
  white-space: nowrap;
  cursor: pointer;
  /*padding-right: 0.25rem;*/
  margin: 0;
  padding: 0;
}

.picsbar-label-container {
  container-type: inline-size;
}

.picsbar-cell-label {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
}

@container (max-width: 30px) {
  .picsbar-cell-label {
    display: none;
  }
}

.picsbar td:nth-child(even) {
  background-color: var(--table-row-even-bg);
}

.picsbar td:nth-child(odd) {
  background-color: var(--table-row-odd-bg);
}

.picsbar-tooltip {
  position: relative;
}

.picsbar-tooltip .picsbar-tooltiptext {
  width: 120px;
  bottom: 100%;
  left: 50%;
  margin-left: -60px; /* Use half of the width (120/2 = 60), to center the tooltip */

  visibility: hidden;
  background-color: var(--sb-orange);
  color: #fff;
  text-align: center;
  font-weight: bold;
  border-radius: 6px;
  padding: 5px 0;
  /* Position the tooltip */
  position: absolute;
  z-index: 1;
}

.picsbar-tooltip .picsbar-tooltiptext-r {
  width: 120px;
  bottom: 100%;
  left: 50%;
  margin-left: 0px; /* Use half of the width (120/2 = 60), to center the tooltip */

  visibility: hidden;
  background-color: var(--sb-orange);
  color: #fff;
  text-align: center;
  font-weight: bold;
  border-radius: 6px;
  padding: 5px 0;
  /* Position the tooltip */
  position: absolute;
  z-index: 1;
}

.picsbar-tooltip .picsbar-tooltiptext-l {
  width: 120px;
  bottom: 100%;
  left: 50%;
  margin-left: -120px; /* Use half of the width (120/2 = 60), to center the tooltip */

  visibility: hidden;
  background-color: var(--sb-orange);
  color: #fff;
  text-align: center;
  font-weight: bold;
  border-radius: 6px;
  padding: 5px 0;
  /* Position the tooltip */
  position: absolute;
  z-index: 1;
}

/*
.picsbar-tooltip .picsbar-tooltiptext::after,
.picsbar-tooltip .picsbar-tooltiptext-r::after,
.picsbar-tooltip .picsbar-tooltiptext-l::after {
  content: ' ';
  position: absolute;
  top: 100%;
  left: 50%;
  margin-left: -5px;
  border-width: 5px;
  border-style: solid;
  border-color: var(--sb-orange) transparent transparent transparent;
}
*/

.picsbar-tooltip:hover .picsbar-tooltiptext,
.picsbar-tooltip:hover .picsbar-tooltiptext-r,
.picsbar-tooltip:hover .picsbar-tooltiptext-l {
  visibility: visible;
  white-space: normal;
}

.picsbar-pos {
  table-layout: fixed;
  overflow-x: clip;
  margin: 0;
  border-spacing: 0;
  width: 100%;
}

.picsbar-pos tr {
  height: 6px;
  background-color: transparent;
}

.picsbar-pos td {
  border: none; /*1px solid transparent;*/
  text-align: center;
  white-space: nowrap;
  margin: 0;
  padding: 0;
  /*padding-right: 0.25rem;*/
}

.picsbar-pos tr:hover {
  background-color: transparent;
}

/* Info and control before table */

.info-control {
  background-color: var(--color-infocontrol-bg);
  color: var(--color-infocontrol-text);
  border: none;
  border-radius: 4px;
  display: inline-flex;
  flex-direction: row;
  padding: 0.5rem;
  margin: 0.5rem 0 0.5rem 0;
}

.info-control span {
  margin-right: 1rem;
}

.info-control input {
  cursor: pointer;
  accent-color: var(--sb-orange);
}

/* table */

.header-content {
  display: flex;
  align-items: top;
  justify-content: space-between;
}

.header-content span {
  display: flex;
}

.header-sortable {
  cursor: pointer;
  margin-left: 0.5rem;
  color: var(--sb-grey-medium);
  padding-top: 0.25rem;
}

.header-sortable-selected {
  color: black;
}

.header-list {
  background-color: var(--sb-grey-light);
  color: black;
  font-style: italic;
}

.header-compile {
  background-color: var(--table-head-bg-entryword);
}

.dataset-label {
  text-align: left;
  background-color: var(--color-background);
  color: var(--color-text);
  font-weight: bold;
}

.dataset-label button {
  margin-right: 0.25rem;
  background-color: var(--button-action-bg-color);
  color: var(--button-action-text-color);
  border-radius: 4px;
  border: none;
  cursor: pointer;
  font-weight: bold;
}

.dataset-label button:hover {
  background-color: var(--button-action-bg-hover-color);
  color: var(--button-action-text-hover-color);
}

.dataset-label .hits {
  margin-right: 0.25rem;
}

.icon-placement {
  color: var(--sb-orange);
  vertical-align: top;
  font-size: 0.8rem;
}
</style>
