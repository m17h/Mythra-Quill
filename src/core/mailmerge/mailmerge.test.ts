import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { schema, type SectionAttrs } from '../model/schema'
import { createDocument, plainText, sections } from '../model/document'
import { computeListLabels } from '../model/numbering'
import { createEditorState } from '../model/state'
import { applyTextFormat, formatNumberPicture, parseDate } from './format'
import { DEFAULT_ADDRESS_OPTIONS, DEFAULT_GREETING_OPTIONS, LABELS, activeRows, addEnvelope, addressBlockCode, autoMap, compare, decodeText, detectDelimiter, envelopeSection, evaluate, fieldLabel, fileNameFor, findDuplicates, greetingLineCode, hasMergeFields, ifCode, labelProblem, labelProduct, labelTemplate, mergeEach, mergeFieldCode, mergeToDocument, parseDelimited, previewValues, readMergeFile, recipientsFromObjects, skipIfCode, tableFromJson, tableFromRows, tableToCsv, updateLabels, usedFields, visibleRows, type MergeCursor, type RecipientList } from './index'
import { isDateFormat, readWorkbook, serialToText } from './xlsx'

const people = () => recipientsFromObjects([
  { 'First Name': 'Ada', 'Last Name': 'Lovelace', Title: 'Ms.', Company: '', 'Address Line 1': '12 Main St', City: 'Paris', State: 'TX', 'ZIP Code': '75460', Country: 'United States', Amount: '1234.5', Due: '2026-12-24' },
  { 'First Name': 'Alan', 'Last Name': 'Turing', Title: 'Mr.', Company: 'Bletchley', 'Address Line 1': '1 Park Rd', City: 'London', State: '', 'ZIP Code': 'MK3', Country: 'UK', Amount: '9', Due: '1/2/2027' },
  { 'First Name': 'Grace', 'Last Name': '', Title: '', Company: 'Navy', 'Address Line 1': '', City: '', State: '', 'ZIP Code': '', Country: '', Amount: '', Due: '' }
])
const at = (list: RecipientList, index = 0): MergeCursor => ({ list, rows: activeRows(list), index, sequence: index + 1 })
const field = (code: string) => schema.nodes.field.create({ fieldType: code.split(' ')[0], instruction: code, result: fieldLabel(code.split(' ')[0], code) })
const p = (...content: (string | ReturnType<typeof field>)[]) => schema.nodes.paragraph.create({}, content.map(c => typeof c === 'string' ? schema.text(c) : c))
const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'utf8'))

describe('recipient files', () => {
  it('reads quoted CSV with separators, doubled quotes and line breaks', () => {
    const t = tableFromRows(parseDelimited('Name,Note\r\n"Smith, ""Jo""","line 1\r\nline 2"\r\n plain , "q" \r\n\r\n'))
    expect(t).toEqual({ fields: ['Name', 'Note'], rows: [['Smith, "Jo"', 'line 1\nline 2'], ['plain', 'q']] })
    expect(parseDelimited(tableToCsv(t))).toEqual([t.fields, ...t.rows])
  })
  it('detects the separator and the encoding', () => {
    expect(detectDelimiter('a;b;c\n1,5;2;3\n4,5;6;7')).toBe(';')
    expect(detectDelimiter('a\tb\n1, 2\t3')).toBe('\t')
    expect(decodeText(new Uint8Array(Buffer.from('caf\u00e9', 'latin1')))).toBe('café')
    expect(decodeText(new Uint8Array([0xff, 0xfe, ...Buffer.from('é,b', 'utf16le')]))).toBe('é,b')
    expect(decodeText(new Uint8Array(Buffer.from('name,b\nx,y', 'utf16le')))).toBe('name,b\nx,y')
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes('é')]))).toBe('é')
  })
  it('names blank and repeated columns, and reads JSON', async () => {
    expect(tableFromRows([['a', '', 'A'], ['1', '2', '3']]).fields).toEqual(['a', 'F2', 'A1'])
    expect(tableFromJson('{"people":[{"a":1,"b":null},{"a":true,"c":"x"}]}')).toEqual({ fields: ['a', 'b', 'c'], rows: [['1', '', ''], ['true', '', 'x']] })
    expect(() => tableFromJson('nope')).toThrow(/not valid JSON/)
    await expect(readMergeFile('old.xls', bytes(''))).rejects.toThrow(/\.xlsx or \.csv/)
  })
  it('reads xlsx: shared and inline strings, numbers, dates, formulas, gaps and a chosen sheet', async () => {
    const zip = new JSZip(), ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    zip.file('xl/workbook.xml', `<workbook ${ns}><sheets><sheet name="Hidden" sheetId="1" state="hidden" r:id="rId1"/><sheet name="People" sheetId="2" r:id="rId2"/></sheets></workbook>`)
    zip.file('xl/_rels/workbook.xml.rels', `<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="x/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId4" Type="x/styles" Target="styles.xml"/></Relationships>`)
    zip.file('xl/sharedStrings.xml', `<sst ${ns}><si><t>Name</t></si><si><r><t>Ad</t></r><r><t>a</t></r><rPh sb="0" eb="1"><t>zz</t></rPh></si></sst>`)
    zip.file('xl/styles.xml', `<styleSheet ${ns}><numFmts><numFmt numFmtId="164" formatCode="[$-409]d\\-mmm\\-yy;@"/><numFmt numFmtId="165" formatCode="#,##0 &quot;days&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`)
    zip.file('xl/worksheets/sheet1.xml', `<worksheet ${ns}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>X</t></is></c></row></sheetData></worksheet>`)
    zip.file('xl/worksheets/sheet2.xml', `<worksheet ${ns}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Due</t></is></c><c r="C1" t="str"><v>Sent</v></c><c r="E1" t="str"><v>Sum</v></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="1"><v>46380</v></c><c r="C3" s="2"><v>46380.5</v></c><c r="D3" t="b"><v>1</v></c><c r="E3" s="3"><f>1+1</f><v>0.30000000000000004</v></c></row></sheetData></worksheet>`)
    const data = await zip.generateAsync({ type: 'uint8array' })
    expect(await readWorkbook(data)).toEqual({ sheets: ['Hidden', 'People'], sheet: 'People', table: { fields: ['Name', 'Due', 'Sent', 'F4', 'Sum'], rows: [['Ada', '12/24/2026', '12/24/2026 12:00:00 PM', 'TRUE', '0.3']] } })
    await expect(readWorkbook(data, 'Nope')).rejects.toThrow(/no sheet named/)
    expect((await readWorkbook(data, 'Hidden')).table.fields).toEqual(['X'])
    expect(serialToText(1)).toBe('1/1/1900'); expect(serialToText(61)).toBe('3/1/1900'); expect(serialToText(0.25)).toBe('6:00:00 AM')
    expect(isDateFormat('General')).toBe(false); expect(isDateFormat('#,##0.00_);[Red](#,##0.00)')).toBe(false); expect(isDateFormat('[h]:mm')).toBe(true)
  })
})

describe('recipient list', () => {
  it('matches common column names', () => {
    expect(autoMap(['Given Name', 'surname', 'Address', 'Postcode', 'E-Mail'])).toMatchObject({ firstName: 'Given Name', lastName: 'surname', address1: 'Address', postalCode: 'Postcode', email: 'E-Mail' })
    expect(autoMap(['Address', 'Address 1']).address1).toBe('Address 1')
  })
  it('filters, sorts, excludes and finds duplicates', () => {
    const list = recipientsFromObjects([{ n: 'b', v: '10' }, { n: 'A', v: '9' }, { n: 'c', v: '' }, { n: 'a', v: '9' }])
    expect(visibleRows({ ...list, sort: [{ field: 'v', descending: false }, { field: 'n', descending: true }] }).map(i => list.rows[i].join())).toEqual(['c,', 'A,9', 'a,9', 'b,10'])
    expect(activeRows({ ...list, excluded: new Set([1]), filter: [{ join: 'and', field: 'n', op: 'equals', value: 'a' }, { join: 'or', field: 'v', op: 'greater', value: '9' }] })).toEqual([0, 3])
    expect(findDuplicates(list)).toEqual([[1, 3]])
  })
})

describe('field codes', () => {
  // Every expectation in this block was checked against Word 16.
  it('formats numbers like Word', () => {
    const cases: [number, string, string][] = [[5, '#,##0.00', '   5.00'], [5, '$###.00', '$  5.00'], [-5, '$#,##0.00;($#,##0.00)', '($   5.00)'], [1234.5, '$#,##0.00', '$1,234.50'], [0, '0;-0;zero', 'zero'], [-1234, '$#,##0', '$-1,234'], [12.5, '00.00##', '12.50  '], [5, '+0', '+5'], [5, 'x#', ' 5'], [1250, 'xx', '50'], [1234567, '#,##0', '1,234,567'], [.5, '#.##', ' .5 '], [1234.5, "$#,##0.00 'USD'", '$1,234.50 USD'], [-12, '+0', '-12'], [12, '-0', ' 12'], [12, '+###', '+ 12'], [1, '0%', '1%']]
    for (const [n, picture, out] of cases) expect(`${picture} ${formatNumberPicture(n, picture)}`).toBe(`${picture} ${out}`)
  })
  it('formats text like Word', () => {
    expect(applyTextFormat("john o'brien smith-jones", 'Caps')).toBe("John O'brien Smith-Jones")
    expect(applyTextFormat('HELLO THERE', 'Caps')).toBe('Hello There')
    expect(applyTextFormat('hELLO there', 'FirstCap')).toBe('HELLO there')
    expect(applyTextFormat('1234', 'CardText')).toBe('one thousand two hundred thirty-four')
    expect(applyTextFormat('21', 'OrdText')).toBe('twenty-first')
    expect(applyTextFormat('1234.56', 'DollarText')).toBe('one thousand two hundred thirty-four and 56/100')
    expect(applyTextFormat('1.5', 'Ordinal')).toBe('2nd'); expect(applyTextFormat('4', 'roman')).toBe('iv')
  })
  it('compares like Word', () => {
    expect(compare('Paris', '=', 'paris')).toBe(false); expect(compare('Paris', '=', 'Pa*')).toBe(true)
    expect(compare('', '<', '5')).toBe(true); expect(compare('b', '>', 'A')).toBe(true); expect(compare('10', '>', '9')).toBe(true)
  })
  it('parses dates in list formats', () => {
    for (const s of ['2026-12-24', '12/24/2026', '24/12/2026', '24.12.2026', '24 December 2026', 'Dec 24, 2026', 'Thursday, December 24, 2026', '12/24/26']) expect([s, parseDate(s)?.toDateString()]).toEqual([s, 'Thu Dec 24 2026'])
    expect(parseDate('12/24/2026 3:05 PM')?.getHours()).toBe(15)
    for (const s of ['', 'hello', '2/30/2026', '12']) expect(parseDate(s)).toBeNull()
  })
  it('evaluates merge fields with switches', () => {
    const c = at(people()), run = (code: string, cursor = c) => evaluate(code, cursor).text
    expect(run('MERGEFIELD First_Name \\* Upper')).toBe('ADA')
    expect(run('MERGEFIELD "first name" \\* MERGEFORMAT')).toBe('Ada')
    expect(run('MERGEFIELD Amount \\# "$#,##0.00"')).toBe('$1,234.50')
    expect(run('MERGEFIELD Due \\@ "MMMM d, yyyy"')).toBe('December 24, 2026')
    expect(run(mergeFieldCode('City', { before: 'in "', after: '"' }))).toBe('in "Paris"')
    expect(run(mergeFieldCode('Company', { before: 'at ' }))).toBe('')
    expect(run('MERGEFIELD Missing')).toBe('«Missing»')
    expect(run(ifCode({ field: 'City', op: '=', value: 'Paris' }, 'Bonjour { MERGEFIELD First_Name }', 'Hello'))).toBe('Bonjour Ada')
    expect(run(ifCode({ field: 'Amount', op: '>', value: '100' }, 'big', 'small'), at(people(), 1))).toBe('small')
    expect(evaluate(skipIfCode({ field: 'State', op: '=', value: '' }), at(people(), 1)).skip).toBe(true)
  })
  it('builds address blocks and greetings without leftovers of empty fields', () => {
    const code = addressBlockCode(DEFAULT_ADDRESS_OPTIONS)
    expect(evaluate(code, at(people())).text).toBe('Ms. Ada Lovelace\n12 Main St\nParis, TX 75460\nUnited States')
    expect(evaluate(code, at(people(), 1)).text).toBe('Mr. Alan Turing\nBletchley\n1 Park Rd\nLondon MK3\nUK')
    expect(evaluate(code, at(people(), 2)).text).toBe('Grace\nNavy')
    expect(evaluate(addressBlockCode({ ...DEFAULT_ADDRESS_OPTIONS, countryMode: 'other', country: 'United States' }), at(people())).text).not.toContain('United States')
    const greeting = greetingLineCode(DEFAULT_GREETING_OPTIONS)
    expect(evaluate(greeting, at(people())).text).toBe('Dear Ms. Lovelace,')
    expect(evaluate(greeting, at(people(), 2)).text).toBe('Dear Sir or Madam,')
  })
})

describe('merging', () => {
  const letter = () => {
    const doc = createDocument([p('Dear ', field('MERGEFIELD First_Name'), ','), schema.nodes.paragraph.create({ numId: 'decimal' }, schema.text('One')), schema.nodes.paragraph.create({ numId: 'decimal' }, schema.text('Two'))])
    return createEditorState(doc).doc
  }
  it('gives each record a section that restarts page and list numbers, with unique ids', async () => {
    const { doc, records } = await mergeToDocument(letter(), people())
    doc.check()
    expect(records).toBe(3)
    expect(sections(doc).map(s => [s.attrs.breakType, s.attrs.pageNumberStart])).toEqual([['nextPage', 1], ['nextPage', 1], ['nextPage', 1]])
    expect(plainText(doc)).toBe('Dear Ada,\nOne\nTwo\nDear Alan,\nOne\nTwo\nDear Grace,\nOne\nTwo')
    expect([...computeListLabels(doc).values()].map(l => l.label)).toEqual(['1.', '2.', '1.', '2.', '1.', '2.'])
    expect(createEditorState(doc).doc.eq(doc)).toBe(true) // no ids had to be repaired
    expect(hasMergeFields(doc)).toBe(false)
  })
  it('merges headers per record, or shares them when they hold no fields', async () => {
    const base = letter(), header = (...c: Parameters<typeof p>) => base.type.create(base.attrs, [base.firstChild!.type.create({ ...base.firstChild!.attrs, headers: { default: [p(...c).toJSON()] } }, base.firstChild!.content)])
    const merged = await mergeToDocument(header('For ', field('MERGEFIELD Last_Name')), people())
    expect(sections(merged.doc).map(s => JSON.stringify(s.attrs.headers).match(/For [A-Za-z]*/)?.[0])).toEqual(['For Lovelace', 'For Turing', 'For '])
    const shared = await mergeToDocument(header('Static'), people())
    expect(sections(shared.doc).map(s => Object.keys(s.attrs.headers))).toEqual([['default'], [], []])
    expect(usedFields(header('For ', field(ifCode({ field: 'City', op: '=', value: 'x' }, '', ''))))).toEqual(['City', 'First_Name'])
  })
  it('skips records, keeps formatting and links inside the same letter', async () => {
    const bold = schema.marks.bold.create()
    const doc = createDocument([p(field(skipIfCode({ field: 'State', op: '=', value: '' })), schema.nodes.bookmark.create({ name: 'top', kind: 'point' }) as never, field('REF top')), schema.nodes.paragraph.create({}, field(addressBlockCode(DEFAULT_ADDRESS_OPTIONS)).mark([bold]))])
    const { doc: out, records } = await mergeToDocument(doc, { ...people(), rows: people().rows.concat([people().rows[0]]) })
    expect(records).toBe(2)
    const names: string[] = [], refs: string[] = []
    out.descendants(n => { if (n.type.name === 'bookmark') names.push(n.attrs.name); if (n.type.name === 'field') refs.push(n.attrs.instruction); if (n.isText) expect(n.marks[0].type.name).toBe('bold') })
    expect(names).toEqual(['top', 'top_2']); expect(refs).toEqual(['REF top', 'REF top_2'])
  })
  it('runs a directory on in one section', async () => {
    const { doc } = await mergeToDocument(createDocument([p(field('MERGEFIELD First_Name'))]), people(), { kind: 'directory' })
    expect(doc.childCount).toBe(1); expect(plainText(doc)).toBe('Ada\nAlan\nGrace')
  })
  it('takes a range, reports progress and can be cancelled', async () => {
    const seen: number[] = [], out: string[] = []
    for await (const r of mergeEach(letter(), people(), { range: { from: 1, to: 2 }, onProgress: d => seen.push(d) })) out.push(plainText(r.doc).split('\n')[0])
    expect(out).toEqual(['Dear Alan,', 'Dear Grace,']); expect(seen).toEqual([1, 2])
    await expect(mergeToDocument(letter(), people(), { signal: { aborted: true } })).rejects.toThrow(/cancelled/)
    await expect(mergeToDocument(letter(), { ...people(), excluded: new Set([0, 1, 2]) })).rejects.toThrow(/No recipients/)
  })
  it('merges thousands of records in slices', async () => {
    const list = recipientsFromObjects(Array.from({ length: 5000 }, (_, i) => ({ 'First Name': 'N' + i })))
    let pauses = 0
    const { doc } = await mergeToDocument(letter(), list, { pause: async () => { pauses++ } })
    expect(doc.childCount).toBe(5000); expect(pauses).toBeGreaterThan(0)
  })
  it('previews values and names files', () => {
    const doc = letter()
    expect([...previewValues(doc, people(), 1).values()]).toEqual(['Alan'])
    expect(fileNameFor('Letter «Last Name», «City»', people(), 0, 1)).toBe('Letter Lovelace, Paris')
    expect(fileNameFor('{Record} «Due»/x?.', people(), 1, 7)).toBe('7 1 2 2027 x')
    expect(fileNameFor('con', people(), 0, 1)).toBe('con_')
  })
})

describe('envelopes and labels', () => {
  it('places the delivery address at a fixed spot and keeps page 1 for the letter', () => {
    const s = envelopeSection({ size: '10', delivery: ['A', 'B'], returnAddress: ['Me', 'Here'] })
    expect(s.attrs).toMatchObject({ pageWidth: 684, pageHeight: 297, orientation: 'landscape' })
    expect(s.child(2).attrs.spaceBefore + 2 * 12 + 28.8).toBe(143)
    const state = createEditorState(createDocument([p('Letter')])); let next = state
    addEnvelope({ size: 'dl', delivery: ['A'], returnAddress: [] })(state, tr => { next = state.apply(tr) })
    expect(sections(next.doc).map(x => x.attrs.pageNumberStart)).toEqual([0, null])
    addEnvelope({ size: '10', delivery: ['B'], returnAddress: [] })(next, tr => { next = next.apply(tr) })
    expect(next.doc.childCount).toBe(2)
  })
  it('has sheets that fit their page and add up', () => {
    for (const l of LABELS) expect([l.id, labelProblem(l)]).toEqual([l.id, null])
    // Left and right margins of a sheet match within a point.
    for (const l of LABELS) expect(Math.abs(l.pageWidth - 2 * l.left - l.pitchX * (l.cols - 1) - l.width)).toBeLessThan(1.6)
    expect(labelProblem({ ...labelProduct('5160'), cols: 4 })).toMatch(/wider/)
  })
  it('fills label sheets record by record and leaves the rest of the last sheet empty', async () => {
    const list = recipientsFromObjects(Array.from({ length: 35 }, (_, i) => ({ Name: 'N' + i })))
    const doc = createDocument(undefined).type.create(createDocument().attrs, [labelTemplate(labelProduct('5160'), [p('To: ', field('MERGEFIELD Name'))])])
    const { doc: out, records } = await mergeToDocument(doc, list, { kind: 'labels' })
    expect(records).toBe(2)
    expect(plainText(out).split('\n').filter(Boolean)).toEqual(Array.from({ length: 35 }, (_, i) => 'To: N' + i))
    const attrs = sections(out)[1].attrs as SectionAttrs
    expect([attrs.margins.top, attrs.margins.left]).toEqual([36, 13.5])
  })
  it('copies the first label to the others', () => {
    const doc = createDocument().type.create(createDocument().attrs, [labelTemplate(labelProduct('5163'), [schema.nodes.paragraph.create()])])
    let state = createEditorState(doc)
    state = state.apply(state.tr.insert(5, [schema.text('Hi '), field('MERGEFIELD Name')]))
    updateLabels(state, tr => { state = state.apply(tr) })
    const cells: string[] = []; state.doc.descendants(n => { if (n.type.name === 'table_cell') cells.push(plainText(n)) })
    expect(cells.filter(Boolean)).toHaveLength(10); expect(cells[2]).toBe('«Next Record»Hi «Name»')
  })
})
