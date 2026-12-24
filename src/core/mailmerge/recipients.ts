/** The recipient list: which records are included, their order, filters, duplicates, and Word's standard address fields. */
import { tableFromObjects, type MergeTable } from './data'

export type FilterOp = 'equals' | 'notEquals' | 'less' | 'greater' | 'lessOrEqual' | 'greaterOrEqual' | 'blank' | 'notBlank' | 'contains' | 'notContains'
export const FILTER_OPS: [FilterOp, string][] = [['equals', 'Equal to'], ['notEquals', 'Not equal to'], ['less', 'Less than'], ['greater', 'Greater than'], ['lessOrEqual', 'Less than or equal'], ['greaterOrEqual', 'Greater than or equal'], ['blank', 'Is blank'], ['notBlank', 'Is not blank'], ['contains', 'Contains'], ['notContains', 'Does not contain']]
export interface FilterRule { join: 'and' | 'or'; field: string; op: FilterOp; value: string }
export interface SortRule { field: string; descending: boolean }
export interface RecipientList extends MergeTable {
  /** Rows switched off with their check box. */
  excluded: ReadonlySet<number>
  sort: SortRule[]
  filter: FilterRule[]
  /** Word's Match Fields: standard field -> column. */
  mapping: FieldMapping
}

/** Word's standard address fields with the column names it matches on its own. */
export const STANDARD_FIELDS = {
  uniqueId: ['Unique Identifier', 'id', 'customer id', 'contact id', 'record id'],
  title: ['Courtesy Title', 'title', 'prefix', 'salutation', 'mr/mrs', 'honorific'],
  firstName: ['First Name', 'first', 'firstname', 'given name', 'forename', 'fname'],
  middleName: ['Middle Name', 'middle', 'middlename', 'middle initial'],
  lastName: ['Last Name', 'last', 'lastname', 'surname', 'family name', 'lname'],
  suffix: ['Suffix', 'name suffix'],
  nickname: ['Nickname', 'preferred name'],
  jobTitle: ['Job Title', 'position', 'role'],
  company: ['Company', 'company name', 'organization', 'organisation', 'business', 'employer', 'account name'],
  address1: ['Address 1', 'address', 'address line 1', 'street', 'street address', 'mailing address', 'address1', 'street 1', 'addr1'],
  address2: ['Address 2', 'address line 2', 'address2', 'street 2', 'apartment', 'suite', 'apt', 'unit', 'addr2'],
  city: ['City', 'town', 'suburb', 'locality', 'town/city'],
  state: ['State', 'province', 'county', 'region', 'state/province', 'st'],
  postalCode: ['Postal Code', 'zip', 'zip code', 'zipcode', 'postcode', 'post code', 'zip/postal code', 'plz'],
  country: ['Country or Region', 'country', 'country/region', 'nation'],
  phone: ['Business Phone', 'phone', 'telephone', 'work phone', 'phone number', 'mobile'],
  email: ['E-mail Address', 'email', 'e-mail', 'email address', 'mail'],
  spouseTitle: ['Spouse/Partner Courtesy Title', 'spouse title', 'partner title'],
  spouseFirstName: ['Spouse/Partner First Name', 'spouse first name', 'partner first name'],
  spouseLastName: ['Spouse/Partner Last Name', 'spouse last name', 'partner last name']
} as const satisfies Record<string, readonly string[]>
export type StandardField = keyof typeof STANDARD_FIELDS
export const standardFieldLabel = (f: StandardField): string => STANDARD_FIELDS[f][0]
export type FieldMapping = Partial<Record<StandardField, string>>
/** Columns of a new typed list (Word's New Address List). */
export const NEW_LIST_FIELDS = ['Title', 'First Name', 'Last Name', 'Company Name', 'Address Line 1', 'Address Line 2', 'City', 'State', 'ZIP Code', 'Country or Region', 'Phone', 'E-mail Address']

/** Field names compare without case; spaces, underscores and punctuation are the same (Word writes First_Name for "First Name"). */
export const fieldKey = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '')
/** Word inserts MERGEFIELD names with underscores for anything it cannot use in a bookmark-style name. */
export const wordFieldName = (name: string): string => name.replace(/[^\p{L}\p{N}_]/gu, '_')

export function autoMap(fields: readonly string[]): FieldMapping {
  const byKey = new Map(fields.map(f => [fieldKey(f), f])), used = new Set<string>(), out: FieldMapping = {}
  const names = Object.entries(STANDARD_FIELDS) as [StandardField, readonly string[]][]
  // Best names first for every field, so "Address" is not taken from a list that also has "Address 1".
  for (let rank = 0; rank < 12; rank++) for (const [key, aliases] of names) {
    if (out[key] || !aliases[rank]) continue
    const f = byKey.get(fieldKey(aliases[rank]))
    if (f && !used.has(f)) { out[key] = f; used.add(f) }
  }
  return out
}

export const newRecipientList = (table: MergeTable): RecipientList => ({ ...table, excluded: new Set(), sort: [], filter: [], mapping: autoMap(table.fields) })
export const recipientsFromObjects = (records: Record<string, unknown>[]): RecipientList => newRecipientList(tableFromObjects(records))
export const columnOf = (list: MergeTable, name: string): number => {
  const exact = list.fields.indexOf(name)
  if (exact >= 0) return exact
  const key = fieldKey(name)
  return list.fields.findIndex(f => fieldKey(f) === key)
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const asNumber = (s: string): number | null => { const t = s.replace(/[$€£,%\s]/g, ''); return t !== '' && Number.isFinite(Number(t)) ? Number(t) : null }
/** Numbers compare as numbers, everything else as text without case. */
export function compareValues(a: string, b: string): number {
  const x = asNumber(a), y = asNumber(b)
  return x !== null && y !== null ? x - y : collator.compare(a, b)
}
function matches(value: string, rule: FilterRule): boolean {
  switch (rule.op) {
    case 'blank': return value.trim() === ''
    case 'notBlank': return value.trim() !== ''
    case 'contains': return value.toLowerCase().includes(rule.value.toLowerCase())
    case 'notContains': return !value.toLowerCase().includes(rule.value.toLowerCase())
    case 'equals': return compareValues(value, rule.value) === 0
    case 'notEquals': return compareValues(value, rule.value) !== 0
    case 'less': return compareValues(value, rule.value) < 0
    case 'greater': return compareValues(value, rule.value) > 0
    case 'lessOrEqual': return compareValues(value, rule.value) <= 0
    case 'greaterOrEqual': return compareValues(value, rule.value) >= 0
  }
}
/** AND binds tighter than OR, as in Word's Query Options. */
export function passesFilter(list: MergeTable, row: readonly string[], filter: readonly FilterRule[]): boolean {
  if (!filter.length) return true
  let group = true
  for (const [i, rule] of filter.entries()) {
    if (i && rule.join === 'or') { if (group) return true; group = true }
    if (group) { const col = columnOf(list, rule.field); group = col < 0 || matches(row[col], rule) }
  }
  return group
}
/** Row numbers in list order after filter and sort, including the switched-off ones (what the Edit list shows). */
export function visibleRows(list: RecipientList): number[] {
  const rows = list.rows.map((_, i) => i).filter(i => passesFilter(list, list.rows[i], list.filter))
  const sort = list.sort.map(s => ({ col: columnOf(list, s.field), sign: s.descending ? -1 : 1 })).filter(s => s.col >= 0)
  if (sort.length) rows.sort((a, b) => { for (const { col, sign } of sort) { const d = compareValues(list.rows[a][col], list.rows[b][col]); if (d) return d * sign } return a - b })
  return rows
}
/** The records that take part in the merge, in merge order. */
export const activeRows = (list: RecipientList): number[] => visibleRows(list).filter(i => !list.excluded.has(i))

/** Groups of rows that are the same person: equal name and address, or equal e-mail when there is no name; whole row as a fallback. */
export function findDuplicates(list: RecipientList): number[][] {
  const col = (f: StandardField) => list.mapping[f] ? columnOf(list, list.mapping[f]!) : -1
  const nameCols = [col('firstName'), col('lastName'), col('company')].filter(c => c >= 0)
  const placeCols = [col('address1'), col('postalCode'), col('email')].filter(c => c >= 0)
  const cols = nameCols.length && placeCols.length ? [...nameCols, ...placeCols] : col('email') >= 0 ? [col('email')] : list.fields.map((_, i) => i)
  const groups = new Map<string, number[]>()
  list.rows.forEach((row, i) => {
    const key = cols.map(c => row[c].toLowerCase().replace(/[^\p{L}\p{N}@]+/gu, ' ').trim()).join('\u0001')
    if (!key.replace(/\u0001/g, '')) return
    const g = groups.get(key); if (g) g.push(i); else groups.set(key, [i])
  })
  return [...groups.values()].filter(g => g.length > 1)
}
