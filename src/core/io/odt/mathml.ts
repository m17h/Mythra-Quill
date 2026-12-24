/** MathML to LaTeX for equations embedded in OpenDocument files (presentation MathML from LibreOffice and Word). */
import { txt, type X } from '../docx/xml'

const OPS: Record<string, string> = { '\u2211': '\\sum', '\u220f': '\\prod', '\u222b': '\\int', '\u222c': '\\iint', '\u222e': '\\oint', '\u00b1': '\\pm', '\u2213': '\\mp', '\u00d7': '\\times', '\u00f7': '\\div', '\u22c5': '\\cdot', '\u2217': '*', '\u2212': '-', '\u2264': '\\leq', '\u2265': '\\geq', '\u2260': '\\neq', '\u2248': '\\approx', '\u2261': '\\equiv', '\u221e': '\\infty', '\u2202': '\\partial', '\u2207': '\\nabla', '\u2208': '\\in', '\u2209': '\\notin', '\u2282': '\\subset', '\u2286': '\\subseteq', '\u222a': '\\cup', '\u2229': '\\cap', '\u2192': '\\to', '\u2190': '\\leftarrow', '\u21d2': '\\Rightarrow', '\u21d4': '\\Leftrightarrow', '\u2200': '\\forall', '\u2203': '\\exists', '\u2026': '\\dots', '\u22ef': '\\cdots', '\u2032': "'", '{': '\\{', '}': '\\}', '%': '\\%', '&': '\\&', '#': '\\#', _: '\\_', '\u2061': '', '\u2062': '', '\u2063': '' }
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho varsigma sigma tau upsilon phi chi psi omega'.split(' ')
const ACCENTS: Record<string, string> = { '^': '\\hat', '\u02c6': '\\hat', '\u0302': '\\hat', '~': '\\tilde', '\u02dc': '\\tilde', '\u00af': '\\overline', '\u203e': '\\overline', '\u2192': '\\vec', '\u20d7': '\\vec', '\u02d9': '\\dot', '\u00a8': '\\ddot', '\u23de': '\\overbrace' }
const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh'])
const symbols = (s: string): string => [...s].map(c => {
  const code = c.codePointAt(0)!
  if (OPS[c] !== undefined) return OPS[c].startsWith('\\') && /[a-z]$/i.test(OPS[c]) ? OPS[c] + ' ' : OPS[c]
  if (code >= 0x3b1 && code <= 0x3c9) return `\\${GREEK[code - 0x3b1]} `
  if (code >= 0x391 && code <= 0x3a9) { const n = GREEK[code - 0x391]; return ['gamma', 'delta', 'theta', 'lambda', 'xi', 'pi', 'sigma', 'upsilon', 'phi', 'psi', 'omega'].includes(n) ? `\\${n[0].toUpperCase()}${n.slice(1)} ` : c }
  return c
}).join('')

export function mathmlToLatex(math: X): string {
  const tex = findAnnotation(math); if (tex) return tex
  return row(math.children).replace(/ +/g, ' ').replace(/ ([_^}])/g, '$1').trim()
}
function findAnnotation(x: X): string | null {
  if (x.name === 'annotation' && /tex/i.test(x.attrs.encoding ?? '')) return txt(x).trim() || null
  for (const c of x.children) { const found = findAnnotation(c); if (found) return found }
  return null
}
const items = (x: X): X[] => x.children.filter(c => c.name !== '#text')
const row = (list: X[]): string => list.map(convert).join('')
const group = (x: X | undefined): string => `{${x ? convert(x) : ''}}`
function convert(x: X): string {
  const c = items(x), text = txt(x).trim()
  switch (x.name) {
    case '#text': return ''
    case 'mi': return FUNCTIONS.has(text) ? `\\${text} ` : [...text].length > 1 && !/[^A-Za-z]/.test(text) ? `\\mathrm{${text}}` : x.attrs.mathvariant === 'normal' && /^[A-Za-z]$/.test(text) ? `\\mathrm{${text}}` : x.attrs.mathvariant === 'bold' ? `\\mathbf{${symbols(text)}}` : symbols(text)
    case 'mn': return text
    case 'mo': return symbols(text)
    case 'mtext': case 'ms': return text ? `\\text{${txt(x)}}` : ''
    case 'mspace': return '\\ '
    case 'mfrac': return x.attrs.linethickness === '0' ? `\\binom${group(c[0])}${group(c[1])}` : `\\frac${group(c[0])}${group(c[1])}`
    case 'msqrt': return `\\sqrt{${row(x.children)}}`
    case 'mroot': return `\\sqrt[${c[1] ? convert(c[1]) : ''}]${group(c[0])}`
    case 'msup': return `${base(c[0])}^${group(c[1])}`
    case 'msub': return `${base(c[0])}_${group(c[1])}`
    case 'msubsup': return `${base(c[0])}_${group(c[1])}^${group(c[2])}`
    case 'munder': { const mark = txt(c[1]).trim(); return mark === '_' || mark === '\u0332' ? `\\underline${group(c[0])}` : big(c[0]) ? `${base(c[0])}_${group(c[1])}` : `\\underset${group(c[1])}${group(c[0])}` }
    case 'mover': { const accent = ACCENTS[txt(c[1]).trim()]; return accent ? `${accent}${group(c[0])}` : big(c[0]) ? `${base(c[0])}^${group(c[1])}` : `\\overset${group(c[1])}${group(c[0])}` }
    case 'munderover': return `${base(c[0])}_${group(c[1])}^${group(c[2])}`
    case 'mfenced': return `\\left${fence(x.attrs.open ?? '(')}${c.map(convert).join(symbols((x.attrs.separators ?? ',')[0] ?? ''))}\\right${fence(x.attrs.close ?? ')')}`
    case 'mtable': return `\\begin{matrix}${c.map(r => items(r).map(d => row(d.children)).join(' & ')).join(' \\\\ ')}\\end{matrix}`
    case 'semantics': return c[0] ? convert(c[0]) : ''
    case 'annotation': case 'annotation-xml': return ''
    case 'mphantom': return `\\phantom{${row(x.children)}}`
  }
  return row(x.children)
}
const fence = (s: string): string => s === '' ? '.' : symbols(s).trim()
const big = (x: X | undefined): boolean => /^[\u2211\u220f\u222b-\u2230\u22c0-\u22c3]$|^(lim|max|min|sup|inf)$/.test(txt(x).trim())
const base = (x: X | undefined): string => { if (!x) return '{}'; const s = convert(x); return ['mi', 'mn', 'mo'].includes(x.name) || big(x) ? s.trim() : `{${s}}` }
