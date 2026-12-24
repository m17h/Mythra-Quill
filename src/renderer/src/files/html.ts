/** Browser-only HTML import. The core serializers do not depend on a DOM. */
import { DOMParser as PMDOMParser } from 'prosemirror-model'
import { schema } from '@core/model/schema'
import { defaultDocAttrs } from '@core/model/document'
import { withBlockIds } from '@core/model/state'
import { cleanContent } from '@core/io/cleanContent'
export function importHtml(html: string) {
  const dom = new DOMParser().parseFromString(html, 'text/html')
  dom.querySelectorAll('script,style,iframe,object,embed,.q-footnotes').forEach(n => n.remove())
  dom.querySelectorAll('[href],[src]').forEach(n => { for (const attr of ['href', 'src']) { const value = n.getAttribute(attr) ?? ''; if (/^\s*(javascript|vbscript|file):/i.test(value)) n.removeAttribute(attr) } })
  const parsed = PMDOMParser.fromSchema(schema).parse(dom.body)
  return withBlockIds(schema.nodes.doc.create(defaultDocAttrs(), cleanContent(parsed.content)))
}

