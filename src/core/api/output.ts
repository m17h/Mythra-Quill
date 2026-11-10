/** All outputs pass this redactor, including attrs and stored header/footer/note JSON. */
export function boundedResult(value: Record<string, unknown>): Record<string, unknown> {
  let budget = 50000
  const truncated: { path: string; length: number; reason?: string }[] = []
  const walk = (v: unknown, path: string, depth = 0): unknown => {
    if (depth > 16 || budget <= 0) { truncated.push({ path, length: 0, reason: 'response budget' }); return '[truncated; read a narrower page]' }
    if (typeof v === 'string') {
      if (/data:[^,;]+(?:;[^,]*)?,/i.test(v)) { budget -= 60; return `[embedded data omitted; ${v.length} characters]` }
      const cap = Math.min(10000, Math.max(0, budget)), out = v.slice(0, cap); budget -= out.length + 8
      if (out.length < v.length) truncated.push({ path, length: v.length })
      return out
    }
    if (Array.isArray(v)) {
      const result: unknown[] = []
      for (let i = 0; i < v.length && i < 200 && budget > 0; i++) { budget -= 8; result.push(walk(v[i], `${path}[${i}]`, depth + 1)) }
      if (result.length < v.length) truncated.push({ path, length: v.length, reason: `returned ${result.length} items` })
      return result
    }
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = Object.create(null)
      for (const [k, child] of Object.entries(v)) { budget -= k.length + 8; out[k] = walk(child, path ? `${path}.${k}` : k, depth + 1); if (budget <= 0) break }
      return out
    }
    budget -= 8; return v
  }
  const result = walk(value, '') as Record<string, unknown>
  if (truncated.length) result.truncated = truncated.slice(0, 200)
  return result
}

