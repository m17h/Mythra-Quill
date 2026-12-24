// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { registerAllCommands } from '@renderer/commands/actions'
import { getCommand } from '@renderer/commands/registry'
import { FILE_COMMANDS } from '@renderer/commands/commandInfo'
import { bindingRows, filterRows } from '@renderer/dialogs/CustomizeDialog'
import { blocksOf, inlineParts, searchHelp } from './search'
import { HELP_SECTIONS, HELP_TOPICS } from './topics'
import { WHATS_NEW } from './whatsNew'

beforeAll(() => registerAllCommands())
const known = (id: string) => Boolean(getCommand(id)) || FILE_COMMANDS.some(f => f.id === id)

describe('help', () => {
  it('has unique topics in known sections, and every command it names exists', () => {
    expect(new Set(HELP_TOPICS.map(t => t.id)).size).toBe(HELP_TOPICS.length)
    for (const t of HELP_TOPICS) {
      expect(HELP_SECTIONS, t.id).toContain(t.section)
      for (const s of t.show ?? []) expect(known(s.command), `${t.id}: ${s.command}`).toBe(true)
      for (const m of t.body.join('\n').matchAll(/\{key:([\w.]+)[^}]*\}/g)) expect(known(m[1]), `${t.id}: ${m[1]}`).toBe(true)
    }
  })
  it('What’s New links to topics and commands that exist', () => {
    for (const v of WHATS_NEW) for (const i of v.items) {
      if (i.topic) expect(HELP_TOPICS.some(t => t.id === i.topic), i.title).toBe(true)
      if (i.show) expect(known(i.show.command), i.title).toBe(true)
    }
  })
  it.each([['how do I add page numbers', /page number/i], ['shortcut', /shortcut/i], ['claude', /claude/i], ['pdf', /pdf|export/i]])('answers "%s"', (q, title) => {
    expect(searchHelp(q).slice(0, 3).some(t => title.test(t.title + t.keywords + t.body.join()))).toBe(true)
  })
  it('never points to another company’s site', () => expect(JSON.stringify(HELP_TOPICS)).not.toMatch(/https?:/))
  it('reads the small text format', () => {
    expect(blocksOf(['Hello', '- a', '- b', '1. c'])).toEqual([{ kind: 'p', text: 'Hello' }, { kind: 'ul', items: ['a', 'b'] }, { kind: 'ol', items: ['c'] }])
    expect(inlineParts('Press **Bold** or {key:format.bold}.')).toContainEqual({ key: 'format.bold' })
  })
})
describe('customize lists', () => {
  it('lists commands once and searches by name, group and keys', () => {
    const rows = bindingRows()
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length)
    expect(filterRows(rows, 'word count', () => []).some(r => r.id === 'review.wordCount')).toBe(true)
    expect(filterRows(rows, 'ctrl+shift+q', id => id === 'format.bold' ? ['Mod+Shift+Q'] : []).map(r => r.id)).toEqual(['format.bold'])
  })
})
