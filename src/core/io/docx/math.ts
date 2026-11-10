/** A deliberately non-evaluating LaTeX/OMML bridge. Unknown commands remain visible text. */
import { child, kids, txt, val, tag, esc, type X } from './xml'
const symbols: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  infty: '∞', pm: '±', mp: '∓', times: '×', div: '÷', cdot: '⋅', le: '≤', ge: '≥', ne: '≠', approx: '≈', equiv: '≡', sim: '∼', propto: '∝', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', emptyset: '∅', partial: '∂', nabla: '∇', forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨', to: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftrightarrow: '⇔', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', degree: '°', ell: 'ℓ', hbar: 'ℏ', perp: '⊥', parallel: '∥'
}
const reverse = Object.fromEntries(Object.entries(symbols).map(([a, b]) => [b, a]))
const naries: Record<string, string> = { sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮', oiint: '∯', oiiint: '∰', bigcup: '⋃', bigcap: '⋂', bigvee: '⋁', bigwedge: '⋀' }
const accents: Record<string, string> = { hat: '̂', widehat: '̂', tilde: '̃', widetilde: '̃', vec: '⃗', dot: '̇', ddot: '̈', acute: '́', grave: '̀', breve: '̆', check: '̌' }
const functions = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'exp', 'lim', 'min', 'max', 'det', 'gcd', 'sup', 'inf'])
const mt = (s: string, normal = false) => tag('m:r', {}, (normal ? tag('m:rPr', {}, tag('m:nor')) : '') + tag('m:t', { 'xml:space': 'preserve' }, esc(s)))
const me = (s: string) => tag('m:e', {}, s)
const mv = (n: string, v: unknown) => tag('m:' + n, { 'm:val': v })
const braces = (s: string) => `{${s}}`
const latexText = (s: string) => [...s].map(c => reverse[c] ? '\\' + reverse[c] + ' ' : /[{}#%&_$]/.test(c) ? '\\' + c : c === '\\' ? '\\backslash ' : c).join('')

export function ommlToLatex(x?: X): string {
  if (!x) return ''
  const get = (n: string) => ommlToLatex(child(x, n))
  const sequence = () => x.children.filter(c => !c.name.endsWith('Pr')).map(ommlToLatex).join('')
  switch (x.name) {
    case '#text': return ''
    case 't': return latexText(txt(x))
    case 'r': { const s = kids(x, 't').map(txt).join(''); return child(child(x, 'rPr'), 'nor') ? '\\text' + braces(s.replace(/[{}]/g, '\\$&')) : latexText(s) }
    case 'f': { const type = val(child(x, 'fPr'), 'type'); return (type === 'lin' ? '\\lfrac' : type === 'skw' ? '\\sfrac' : type === 'noBar' ? '\\genfrac{}{}{0pt}{}' : '\\frac') + braces(get('num')) + braces(get('den')) }
    case 'sSup': return braces(get('e')) + '^' + braces(get('sup'))
    case 'sSub': return braces(get('e')) + '_' + braces(get('sub'))
    case 'sSubSup': return braces(get('e')) + '_' + braces(get('sub')) + '^' + braces(get('sup'))
    case 'rad': { const deg = get('deg'); return '\\sqrt' + (deg && val(child(x, 'radPr'), 'degHide') !== '1' ? `[${deg}]` : '') + braces(get('e')) }
    case 'nary': { const p = child(x, 'naryPr'), chr = val(p, 'chr') ?? '∫', cmd = Object.entries(naries).find(([, c]) => c === chr)?.[0] ?? 'int'; return '\\' + cmd + (val(p, 'limLoc') === 'undOvr' ? '\\limits' : '\\nolimits') + (val(p, 'subHide') === '1' || !get('sub') ? '' : '_' + braces(get('sub'))) + (val(p, 'supHide') === '1' || !get('sup') ? '' : '^' + braces(get('sup'))) + braces(get('e')) }
    case 'd': { const p = child(x, 'dPr'), begin = val(p, 'begChr') ?? '(', end = val(p, 'endChr') ?? ')', delim = (s: string) => s === '' ? '.' : s === '{' || s === '}' ? '\\' + s : s === '⟨' ? '\\langle' : s === '⟩' ? '\\rangle' : s === '‖' ? '\\Vert' : s; return '\\left' + delim(begin) + ' ' + kids(x, 'e').map(ommlToLatex).join('\\middle' + (val(p, 'sepChr') ?? '|') + ' ') + '\\right' + delim(end) + ' ' }
    case 'm': return '\\begin{matrix}' + kids(x, 'mr').map(r => kids(r, 'e').map(ommlToLatex).join(' & ')).join(' \\\\ ') + '\\end{matrix}'
    case 'eqArr': return '\\begin{aligned}' + kids(x, 'e').map(ommlToLatex).join(' \\\\ ') + '\\end{aligned}'
    case 'acc': { const chr = val(child(x, 'accPr'), 'chr') ?? '̂'; return '\\' + (Object.entries(accents).find(([, c]) => c === chr)?.[0] ?? 'hat') + braces(get('e')) }
    case 'bar': return (val(child(x, 'barPr'), 'pos') === 'bot' ? '\\underline' : '\\overline') + braces(get('e'))
    case 'func': { const fname = child(child(x, 'fName'), 'limLow') ? get('fName') : kids(child(x, 'fName'), 'r').map(r => kids(r, 't').map(txt).join('')).join(''); return (/^\\lim_/.test(fname) ? fname : functions.has(fname) ? '\\' + fname : '\\operatorname' + braces(fname)) + braces(get('e')) }
    case 'limLow': { const base = get('e'); return base === 'lim' ? '\\lim_' + braces(get('lim')) : '\\underset' + braces(get('lim')) + braces(base) }
    case 'limUpp': return '\\overset' + braces(get('lim')) + braces(get('e'))
    case 'groupChr': return (val(child(x, 'groupChrPr'), 'pos') === 'bot' ? '\\underbrace' : '\\overbrace') + braces(get('e'))
    case 'box': case 'borderBox': return '\\boxed' + braces(get('e'))
    case 'phant': return '\\phantom' + braces(get('e'))
    default: return sequence()
  }
}

class LatexReader {
  private tokens: string[]
  private i = 0
  constructor(source: string) { this.tokens = source.match(/\\[a-zA-Z]+|\\[\s\S]|[\s\S]/gu) ?? [] }
  private peek() { return this.tokens[this.i] ?? '' }
  private take() { return this.tokens[this.i++] ?? '' }
  private space() { while (/^\s$/.test(this.peek())) this.i++ }
  private rawGroup(): string {
    this.space(); if (this.take() !== '{') return ''
    let depth = 1, out = ''
    while (this.i < this.tokens.length && depth) { const t = this.take(); if (t === '{') depth++; if (t === '}') depth--; if (depth) out += t }
    return out
  }
  private argument(withScripts = false): string {
    this.space(); if (this.peek() === '{') { this.take(); const s = this.sequence(['}']); if (this.peek() === '}') this.take(); return s }
    let a = this.atom(); this.space()
    if (withScripts && (this.peek() === '_' || this.peek() === '^')) { const l = this.limits(); a = tag(l.sub && l.sup ? 'm:sSubSup' : l.sub ? 'm:sSub' : 'm:sSup', {}, me(a) + (l.sub ? tag('m:sub', {}, l.sub) : '') + (l.sup ? tag('m:sup', {}, l.sup) : '')) }
    return a
  }
  private limits(): { sub: string; sup: string; loc: string } {
    let sub = '', sup = '', loc = 'subSup'; this.space()
    if (this.peek() === '\\limits' || this.peek() === '\\nolimits') loc = this.take() === '\\limits' ? 'undOvr' : 'subSup'
    this.space()
    while (this.peek() === '_' || this.peek() === '^') { const t = this.take(), value = this.argument(); if (t === '_') sub = value; else sup = value; this.space() }
    return { sub, sup, loc }
  }
  private delimiter(): string { this.space(); const t = this.take(); return ({ '.': '', '\\{': '{', '\\}': '}', '\\langle': '⟨', '\\rangle': '⟩', '\\vert': '|', '\\Vert': '‖', '\\|': '‖' } as Record<string, string>)[t] ?? t }
  private atom(): string {
    this.space(); const t = this.take(); if (!t) return ''
    if (t === '{') { const s = this.sequence(['}']); if (this.peek() === '}') this.take(); return s }
    if (!t.startsWith('\\')) return mt(t)
    const cmd = t.slice(1)
    if (symbols[cmd]) return mt(symbols[cmd])
    if (['frac', 'dfrac', 'tfrac', 'sfrac', 'lfrac', 'binom', 'genfrac'].includes(cmd)) {
      let begin = '', end = '', type = cmd === 'sfrac' ? 'skw' : cmd === 'lfrac' ? 'lin' : cmd === 'binom' ? 'noBar' : 'bar'
      if (cmd === 'genfrac') { begin = this.rawGroup(); end = this.rawGroup(); const thickness = this.rawGroup(); this.rawGroup(); if (/^0(?:pt)?$/.test(thickness)) type = 'noBar' }
      const n = this.argument(), d = this.argument(), f = tag('m:f', {}, tag('m:fPr', {}, mv('type', type)) + tag('m:num', {}, n) + tag('m:den', {}, d))
      return cmd === 'binom' || begin || end ? tag('m:d', {}, tag('m:dPr', {}, mv('begChr', cmd === 'binom' ? '(' : begin) + mv('endChr', cmd === 'binom' ? ')' : end)) + me(f)) : f
    }
    if (cmd === 'sqrt') { this.space(); let deg = ''; if (this.peek() === '[') { this.take(); deg = this.sequence([']']); if (this.peek() === ']') this.take() } return tag('m:rad', {}, tag('m:radPr', {}, mv('degHide', deg ? 0 : 1)) + tag('m:deg', {}, deg) + me(this.argument())) }
    if (naries[cmd]) { const l = this.limits(); return tag('m:nary', {}, tag('m:naryPr', {}, mv('chr', naries[cmd]) + mv('limLoc', l.loc) + mv('subHide', l.sub ? 0 : 1) + mv('supHide', l.sup ? 0 : 1)) + tag('m:sub', {}, l.sub) + tag('m:sup', {}, l.sup) + me(this.argument(true))) }
    if (cmd === 'left') { const begin = this.delimiter(), parts = [this.sequence(['\\right', '\\middle'])]; let sep = '|'; while (this.peek() === '\\middle') { this.take(); sep = this.delimiter(); parts.push(this.sequence(['\\right', '\\middle'])) } let end = ''; if (this.peek() === '\\right') { this.take(); end = this.delimiter() } return tag('m:d', {}, tag('m:dPr', {}, mv('begChr', begin) + mv('sepChr', sep) + mv('endChr', end)) + parts.map(me).join('')) }
    if (cmd === 'begin') {
      const env = this.rawGroup(), rows: string[][] = [[]]
      while (this.i < this.tokens.length && this.peek() !== '\\end') { rows.at(-1)!.push(this.sequence(['&', '\\\\', '\\end'])); if (this.peek() === '&') this.take(); else if (this.peek() === '\\\\') { this.take(); rows.push([]) } else break }
      if (this.peek() === '\\end') { this.take(); this.rawGroup() }
      if (!rows.at(-1)!.length) rows.pop()
      let body = env === 'aligned' || env === 'eqnarray' || env === 'gathered' ? tag('m:eqArr', {}, tag('m:eqArrPr') + rows.map(r => me(r.join(mt('&', true)))).join('')) : tag('m:m', {}, tag('m:mPr') + rows.map(r => tag('m:mr', {}, r.map(me).join(''))).join(''))
      const delimiters: Record<string, string[]> = { pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''] }
      if (delimiters[env]) body = tag('m:d', {}, tag('m:dPr', {}, mv('begChr', delimiters[env][0]) + mv('endChr', delimiters[env][1])) + me(body))
      return body
    }
    if (accents[cmd]) return tag('m:acc', {}, tag('m:accPr', {}, mv('chr', accents[cmd])) + me(this.argument()))
    if (['bar', 'overline', 'underline'].includes(cmd)) return tag('m:bar', {}, tag('m:barPr', {}, mv('pos', cmd === 'underline' ? 'bot' : 'top')) + me(this.argument()))
    if (cmd === 'overbrace' || cmd === 'underbrace') return tag('m:groupChr', {}, tag('m:groupChrPr', {}, mv('chr', cmd === 'underbrace' ? '⏟' : '⏞') + mv('pos', cmd === 'underbrace' ? 'bot' : 'top') + mv('vertJc', cmd === 'underbrace' ? 'top' : 'bot')) + me(this.argument()))
    if (cmd === 'overset' || cmd === 'underset') { const lim = this.argument(), e = this.argument(); return tag(cmd === 'overset' ? 'm:limUpp' : 'm:limLow', {}, me(e) + tag('m:lim', {}, lim)) }
    if (['boxed', 'box', 'phantom'].includes(cmd)) return tag(cmd === 'phantom' ? 'm:phant' : 'm:borderBox', {}, me(this.argument()))
    if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mathbf' || cmd === 'mathit') return mt(this.rawGroup().replace(/\\([{}%&#_$])/g, '$1'), cmd !== 'mathit')
    if (functions.has(cmd) || cmd === 'operatorname') {
      let name = cmd === 'operatorname' ? mt(this.rawGroup(), true) : mt(cmd, true)
      // lim uses a real lower-limit function, not a subscripted text run.
      if (cmd === 'lim') { const l = this.limits(); name = tag('m:limLow', {}, me(mt(cmd)) + tag('m:lim', {}, l.sub)) }
      return tag('m:func', {}, tag('m:funcPr') + tag('m:fName', {}, name) + me(this.argument(true)))
    }
    if ([',', ';', ':', '!', ' ', 'quad', 'qquad'].includes(cmd)) return mt(cmd === '!' ? '' : ' ')
    if (cmd === 'backslash') return mt('\\')
    return mt(cmd.length === 1 ? cmd : t)
  }
  sequence(stops: string[] = []): string {
    let out = ''
    while (this.i < this.tokens.length) { this.space(); if (!this.peek() || stops.includes(this.peek())) break; let a = this.atom(); this.space(); if (this.peek() === '_' || this.peek() === '^') { const l = this.limits(); a = tag(l.sub && l.sup ? 'm:sSubSup' : l.sub ? 'm:sSub' : 'm:sSup', {}, me(a) + (l.sub ? tag('m:sub', {}, l.sub) : '') + (l.sup ? tag('m:sup', {}, l.sup) : '')) } out += a }
    return out
  }
}
export function latexToOmml(latex: string, display = false): string {
  const math = tag('m:oMath', {}, new LatexReader(latex).sequence())
  return display ? tag('m:oMathPara', {}, tag('m:oMathParaPr', {}, mv('jc', 'center')) + math) : math
}
