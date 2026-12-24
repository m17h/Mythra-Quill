import { describe, expect, it } from 'vitest'
import { buildFormulaCode, cellNumber, evaluateFormula, formatFormula, parseFormula, parseFormulaCode, type FormulaContext } from './formula'
const grid = [[1, 2, 3], [4, 5, 6], [7, 8, 9]]
const ctx: FormulaContext = {
  positional: dir => dir === 'ABOVE' ? [10, 20, 30] : dir === 'LEFT' ? [2, 4] : [],
  range: ({ from, to }) => grid.flatMap((r, y) => r.filter((_, x) => (from.row === null || y >= from.row && y <= to.row!) && (from.col === null || x >= from.col && x <= to.col!))),
  bookmark: n => n.toLowerCase() === 'rate' ? '15%' : undefined
}
const calc = (s: string) => evaluateFormula(parseFormula(s), ctx)
const error = (s: string) => { try { calc(s); return null } catch (e) { return (e as Error).message } }
describe('formula language', () => {
  it('evaluates functions, ranges and positions', () => {
    expect(calc('=SUM(ABOVE)')).toBe(60); expect(calc('average(above)')).toBe(20); expect(calc('COUNT(ABOVE)')).toBe(3); expect(calc('PRODUCT(LEFT)')).toBe(8)
    expect(calc('SUM(A1:B2)')).toBe(12); expect(calc('SUM(A1,C3)')).toBe(10); expect(calc('SUM(B:B)')).toBe(15); expect(calc('SUM(2:2)')).toBe(15); expect(calc('MAX(A1:C3)-MIN(A1:C3)')).toBe(8); expect(calc('sum(a1:a2; 100)')).toBe(105)
    expect(calc('SUM(BELOW)')).toBe(0)
  })
  it('follows operator precedence', () => {
    expect(calc('1+2*3^2')).toBe(19); expect(calc('(1+2)*3')).toBe(9); expect(calc('-2^2')).toBe(-4); expect(calc('2^-1')).toBe(.5); expect(calc('10%*50')).toBe(5); expect(calc('A1+B2*rate')).toBeCloseTo(1.75); expect(calc('1,000+1')).toBe(1001); expect(calc('8-3-2')).toBe(3)
  })
  it('evaluates logic and rounding', () => {
    expect(calc('IF(B2>4,1,0)')).toBe(1); expect(calc('IF(AND(A1=1,B1<>2),1,ROUND(2.345,2))')).toBe(2.35); expect(calc('ROUND(1.005,2)')).toBe(1.01); expect(calc('ROUND(-1250,-2)')).toBe(-1300)
    expect(calc('MOD(7,3)')).toBe(1); expect(calc('INT(5.9)')).toBe(5); expect(calc('ABS(-4)')).toBe(4); expect(calc('SIGN(-4)')).toBe(-1); expect(calc('NOT(TRUE)')).toBe(0); expect(calc('DEFINED(nope)')).toBe(0); expect(calc('OR(0,1)')).toBe(1)
  })
  it('reports errors like Word', () => {
    expect(error('1/0')).toBe('!Zero Divide'); expect(error('SUM(')).toBe('!Syntax Error'); expect(error('nope+1')).toBe('!Undefined Bookmark, NOPE'); expect(error('process.exit(1)')).toBe('!Syntax Error'); expect(error('')).toBe('!Syntax Error'); expect(error('EVIL(1)')).toBe('!Syntax Error'); expect(error('IF(1,2)')).toBe('!Syntax Error'); expect(error('('.repeat(5000))).toBe('!Syntax Error')
  })
})
it('reads numbers from cells', () => {
  for (const [t, n] of [['12', 12], ['$1,200.50', 1200.5], ['(35)', -35], ['($1,000)', -1000], ['-4.5', -4.5], ['−3', -3], ['12%', .12], ['8 kg', 8], ['€ 9', 9], ['5 €', 5], ['', null], ['Total', null], ['Q1 2020', null], ['1.2.3', null]] as const) expect([t, cellNumber(t)]).toEqual([t, n])
})
it('applies number pictures', () => {
  for (const [n, p, out] of [[1234.5, '#,##0.00', '1,234.50'], [1234.5, '#,##0', '1,235'], [-1234.5, '$#,##0.00;($#,##0.00)', '($1,234.50)'], [5, '$#,##0.00;($#,##0.00)', '$5.00'], [.256, '0%', '26%'], [.256, '0.00%', '25.60%'], [0, '0;-0;none', 'none'], [7, '000', '007'], [-7, '0', '-7'], [.5, '#.##', '.5'], [3, "0 'items'", '3 items'], [1 / 3, null, '0.33'], [2, null, '2'], [1500, '€#,##0', '€1,500'], [1234567.891, '#,##0.##', '1,234,567.89']] as const) expect([n, p, formatFormula(n, p)]).toEqual([n, p, out])
})
it('parses field codes', () => {
  expect(parseFormulaCode('=SUM(ABOVE) \\# "#,##0.00" \\* MERGEFORMAT')).toEqual({ expression: 'SUM(ABOVE)', format: '#,##0.00' })
  expect(parseFormulaCode(' = A1*2 \\# 0%')).toEqual({ expression: 'A1*2', format: '0%' })
  expect(buildFormulaCode('=SUM(LEFT)', '0%')).toBe('=SUM(LEFT) \\# "0%"')
  expect(parseFormulaCode('DATE')).toBeNull()
})
