/** The part of Claude's system prompt that describes its tools, written from the registry so it can't fall behind it. */
import { isReadTool, toolNames, toolRegistry } from './schemas'

const options = (schema: unknown): string[] => {
  let s = schema as { options?: unknown; def?: { innerType?: unknown } } | undefined
  while (s && !Array.isArray(s.options) && s.def?.innerType) s = s.def.innerType as typeof s
  return Array.isArray(s?.options) ? s.options.filter((o): o is string => typeof o === 'string') : []
}
const summary = (text: string): string => /^[^.]*(?:\.(?=\S)[^.]*)*/.exec(text)![0].trim()

export function toolGuide(): string {
  const line = (name: (typeof toolNames)[number]): string => {
    const actions = options((toolRegistry[name].schema.shape as Record<string, unknown>).action)
    return `- ${name}${actions.length ? ` (${actions.join(', ')})` : ''}: ${summary(toolRegistry[name].description)}`
  }
  const read = toolNames.filter(n => isReadTool(n)), write = toolNames.filter(n => !read.includes(n))
  return `This is everything Mythra Quill lets you do. If a request matches one of these, use it instead of saying the app can't.\nReading:\n${read.map(line).join('\n')}\nChanging:\n${write.map(line).join('\n')}`
}
