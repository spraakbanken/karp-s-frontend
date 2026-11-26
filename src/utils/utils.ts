import type { ByLang } from '@/types/util.types'
import { useI18n } from 'vue-i18n'

import { lexicalStore } from '@/stores/store'

import { i18n } from '@/i18n'

import { clone } from 'es-toolkit'
import {
  BE_STATISTICS_VALUES_ID,
  BE_STATISTICS_VALUE_ID,
  BE_STATISTICS_COUNT_ID,
  DEFAULT_RESULT_TRUE,
  DEFAULT_RESULT_FALSE,
} from '@/utils/constants.ts'
import type { CountHeadersColumn, StatisticsDataset } from '@/types/datasetConfig.ts'

export const buildEqualsQuery = (field: string, value: string | number): string =>
  `equals|${field}|"${String(value).replace(/"/g, '\\"')}"`

export const compileRowSearch = (
  row: StatisticsDataset,
  headers: CountHeadersColumn[],
  compileColumnCount: number,
): { label: string; query: string } | undefined => {
  const clauses: string[] = []
  const labels: string[] = []

  for (let index = 0; index < compileColumnCount; index++) {
    const header = headers[index]
    const value = row[index]

    if (!header || (typeof value !== 'string' && typeof value !== 'number')) {
      return undefined
    }

    const stringValue = String(value)
    clauses.push(buildEqualsQuery(header.columnField, stringValue))
    labels.push(stringValue)
  }

  if (clauses.length === 0) {
    return undefined
  }

  return {
    label: labels.join(' & '),
    query: clauses.length === 1 ? clauses[0] : `and(${clauses.join('||')})`,
  }
}

// Return propeer text according to locale
export const th = (x?: ByLang | string): string | undefined => {
  if (typeof x == 'string') {
    return x
  }
  if (typeof x === 'undefined') {
    return ''
  } else {
    const { locale } = useI18n()
    if (locale.value == 'en') {
      return x['eng']
    } else {
      return x['swe']
    }
  }
}

// Format date according to locale
export const getDate = (date: Date) => {
  const { locale } = useI18n()

  return date.toLocaleDateString(locale.value, { dateStyle: 'long' })
}

export const secondsToDate = (seconds: string): string => {
  const date = new Date(parseInt(seconds) * 1000)
  return date.toISOString().substring(0, 10)
}

export const formatInt = (num: number): string => {
  const { locale } = useI18n()

  return num.toLocaleString(locale.value)
}

export const formatNumber = (num: number): string => {
  const { t, locale } = useI18n()

  const map = [
    { suffix1: t('number.trillion'), suffix: t('number.trillions'), threshold: 1e12 },
    { suffix1: t('number.billion'), suffix: t('number.billions'), threshold: 1e9 },
    { suffix1: t('number.million'), suffix: t('number.millions'), threshold: 1e6 },
    { suffix1: t('number.thousand'), suffix: t('number.thousands'), threshold: 1e3 },
    { suffix1: '', suffix: '', threshold: 1 },
  ]

  const found = map.find((x) => Math.abs(num) >= x.threshold)
  if (found) {
    const formattedNumber: number = num / found?.threshold
    const fractionDigits = found?.threshold === 1e3 && formattedNumber < 10 ? 1 : 0
    const formatted =
      formattedNumber.toLocaleString(locale.value, {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
        useGrouping: true,
      }) +
      ' ' +
      (formattedNumber < 1.5 ? found.suffix1 : found.suffix)
    return formatted
  }

  return num.toString()
}

/*
export const formatNumber = (num: number): string => {
  const map = [
    { suffix: 'T', threshold: 1e12 },
    { suffix: 'G', threshold: 1e9 },
    { suffix: 'M', threshold: 1e6 },
    { suffix: 'K', threshold: 1e3 },
    { suffix: '', threshold: 1 },
  ]

  const found = map.find((x) => Math.abs(num) >= x.threshold)
  if (found) {
    const formatted = (num / found.threshold).toFixed(found.suffix === 'K' ? 1 : 0) + found.suffix
    return formatted
  }

  return num.toString()
}
*/

export const camelify = (p: string): string => {
  return p.toLowerCase().replace(/(_\w)/g, (m) => m.toUpperCase().substring(1))
}

function getFilenameFromUrl(url: string): string | null {
  /*
  try {
    const parsedUrl = new URL(url)
    const pathSegments = parsedUrl.pathname.split('/')
    return pathSegments[pathSegments.length - 1] || null // Return last segment or null if not found
  } catch (error) {
    console.error('Invalid URL:', error)
    return null // Handle invalid URLs
  }
  */
  return i18n.global.t('table.link')
}

const detectConstant = (x: string): string => {
  if (x === DEFAULT_RESULT_TRUE) {
    x = i18n.global.t('result.true')
  } else if (x === DEFAULT_RESULT_FALSE) {
    x = i18n.global.t('result.false')
  }
  return String(x)
}

// check if field has category labels, and if so, get the label for the value in the current language

const checkForLabel = (fieldName: string, fieldValue: string): string => {
  const lexicalStorage = lexicalStore()
  const categoryLabels = lexicalStorage.currentConfig.fields[fieldName]?.categoryLabels
  if (categoryLabels !== null && categoryLabels !== undefined) {
    const language = lexicalStorage.activeLocale === 'sv' ? 'swe' : 'eng'
    const label = categoryLabels[fieldValue]?.[language]
    return ' - ' + label
  } else {
    return ''
  }
}

// format a cell value for display in a table

export const formatCell = (
  fieldName: string,
  fieldValue: number | string | string[] | object,
  divider: string = '<br>',
  solo: boolean = false,
  showCount: boolean = true,
  renderHtml: boolean = false,
): string => {
  let cell: string = ''
  // function to escape HTML special characters so the HTML doesn't get rendered
  const escapeHtml = (value: string): string =>
    value.replace(/[&<>"']/g, (character) => {
      switch (character) {
        case '&':
          return '&amp;'
        case '<':
          return '&lt;'
        case '>':
          return '&gt;'
        case '"':
          return '&quot;'
        default:
          return '&#39;'
      }
    })
  const formatValue = (value: string): string => (renderHtml ? value : escapeHtml(value))

  if (fieldValue !== null) {
    if (Array.isArray(fieldValue)) {
      if (fieldValue.length > 0) {
        fieldValue.every((item) => {
          cell = cell + (cell ? divider : '') + formatValue(detectConstant(item))
          return true
        })
      }
    } else if (typeof fieldValue === 'object' && fieldValue !== null) {
      // value(s)
      const statistics = fieldValue as Record<string, unknown>
      const values = statistics[BE_STATISTICS_VALUES_ID]

      if (Array.isArray(values)) {
        values.forEach((v: unknown) => {
          if (typeof v === 'object' && v !== null) {
            const statistic = v as Record<string, unknown>

            let vvalue: string = ''
            let displayValue: string = ''
            let vcount: number = -1
            if (BE_STATISTICS_VALUE_ID in v) {
              vvalue =
                statistic[BE_STATISTICS_VALUE_ID] !== null
                  ? String(statistic[BE_STATISTICS_VALUE_ID])
                  : '<i>n/a</i>'
              displayValue =
                statistic[BE_STATISTICS_VALUE_ID] !== null ? formatValue(vvalue) : vvalue
            }

            if (typeof statistic[BE_STATISTICS_COUNT_ID] === 'number') {
              vcount = statistic[BE_STATISTICS_COUNT_ID]
            }

            cell +=
              (cell ? ', ' : '') +
              displayValue +
              formatValue(checkForLabel(fieldName, vvalue)) +
              (showCount ? ': ' + String(vcount) : '')
          }
        })
      }
      // base count
      if (showCount) {
        if (BE_STATISTICS_COUNT_ID in fieldValue) {
          cell =
            cell +
            '<span class="sum-right"><b>' +
            (!solo ? (cell ? ' ' : '') : '') +
            formatValue(String(statistics[BE_STATISTICS_COUNT_ID])) +
            '</b></span>'
        }
      }
    } else if (typeof fieldValue === 'string' && fieldValue.startsWith('https://')) {
      cell =
        "<a class='cell-clickable' href='" +
        escapeHtml(fieldValue) +
        "' target=_blank >" +
        formatValue(getFilenameFromUrl(fieldValue) ?? '') +
        '</a>'
    } else {
      // check if field has category labels, and if so, get the label for the value in the current language
      /*
      const lexicalStorage = lexicalStore()
      const categoryLabels = lexicalStorage.currentConfig.fields[fieldName]?.categoryLabels
      if (categoryLabels !== null && categoryLabels !== undefined) {
        const language = lexicalStorage.activeLocale === 'sv' ? 'swe' : 'eng'
        //const label = categoryLabels[fieldValue]?.[language]
        const label = checkForLabel(fieldName, String(fieldValue))
        cell = label != '' ? `${fieldValue}${label}` : String(fieldValue)
      } else {
        // return the value as a string, but check if it is a constant (true/false) and return the localized version
        cell = detectConstant(String(fieldValue))
      }
      */
      cell =
        formatValue(detectConstant(String(fieldValue))) +
        formatValue(checkForLabel(fieldName, String(fieldValue)))
    }
  } else {
    cell = '-'
  }
  return cell
}

export const isImage = (x: unknown): boolean => {
  let retval = false
  if (x != null) {
    if (typeof x === 'string') {
      if (x.slice(-4) === '.png') {
        retval = true
      }
    }
  }
  return retval
}

/** The number of milliseconds in a full day. */
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Add or subtract a number of days to a date
 *
 * Works with 24-hour cycles, so the hour (and possibly date) will change across DST changes.
 **/
export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * DAY_MS)
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Trigger a file download in the browser by adding a temporary link and click it */
export function downloadFile(data: string | Blob, filename: string) {
  // The url is temporary and bound to the window and document, and represents (does not contain) the data.
  // https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static
  const url = window.URL.createObjectURL(new Blob([data]))

  // Create an invisible link element and "click" it. This makes the browser save the file.
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()

  // Clear the temporary url.
  window.URL.revokeObjectURL(url)
}

/** Leaves an array unchanged but returns [x] for a non-array value x. */
export const enarray = <T>(x: T | T[]): T[] => (Array.isArray(x) ? x : [x])

/** Formats an ISO 8601 date as "YYYY-MM-DD hh:mm:ss" */
export function formatDate(dateStr: string) {
  return dateStr.slice(0, 19).replace('T', ' ')
}

/** Add or change a filename extension */
export function ensureExtension(filename: string, ext: string) {
  return filename.replace(/(.+)\.[^/.]*$/, '$1') + '.' + ext
}

/** Add trailing slash to a URL if it doesn't already have one */
export function ensureTrailingSlash(url: string) {
  return url.replace(/\/*$/, '/')
}

/** Join path segments and normalize.
 *
 * Similar to Node.js path.join but not as complete.
 */
export function pathJoin(...parts: string[]) {
  return parts.map((part) => part.replace(/^\/+/, '').replace(/\/+$/, '')).join('/')
}

/**
 * Calls an async function, and if it is rejected, retries a given number of times.
 *
 * @throws The last rejection if the number of retries is exhausted.
 */
export async function retry<T>(f: () => Promise<T>, retries: number = 3): Promise<T> {
  try {
    return await f()
  } catch (error) {
    if (retries - 1) return retry(f, retries - 1)
    else throw error
  }
}

/** Remove and add properties in `obj` in-place, to match names in `keys`. */
export function setKeys<T>(obj: Record<string, T>, keys: string[], defaultValue: T) {
  // Remove non-matching items.
  for (const key in obj) {
    if (!keys.includes(key)) {
      delete obj[key]
    }
  }

  // Add new items.
  for (const key of keys) {
    obj[key] = obj[key] || clone(defaultValue)
  }

  return obj
}

/** Create a random string of around 11 chars in the [0-9a-z] range. */
export const randomString = () => Math.random().toString(36).slice(2)

/* create a random id for arrays */
export const randomId = (): number => {
  return Date.now() + Math.floor(Math.random() * 1000)
}

/** Execute callback, catch and return any exception, otherwise return undefined. */
// TODO Use attempt and isError from es-toolkit instead
export const getException = (f: () => void): unknown | undefined => {
  try {
    f()
  } catch (e) {
    return e
  }
  return undefined
}

/** Returns the last part after the period ("."), or empty string if there is none */
export const getFilenameExtension = (filename: string) => filename.split('.').slice(1).pop() || ''

// check if a file exists
export const fileExists = async (url: string) => {
  try {
    const response = await fetch(url, { method: 'HEAD' })
    return response.ok
  } catch {
    return false
  }
}

/** If an array, return first element. Otherwise return the whole argument. */
export const unarray = <T>(x: T[] | T): T => (Array.isArray(x) ? x[0] : x)

/** Create dictionary by picking a key and a value from each object in a list. */
export const objsToDict = <
  T extends Record<K, string> & Record<VK, unknown>,
  K extends PropertyKey,
  VK extends PropertyKey,
>(
  objs: T[],
  keyName: K,
  valueName: VK,
) => Object.fromEntries(objs.map((item) => [item[keyName], item[valueName]]))
