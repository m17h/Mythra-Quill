/** Schemas of the design tools (themes, page borders, covers, icons, diagrams, WordArt, effects). Browser-safe: zod only. */
import { z } from 'zod'

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a #rrggbb colour.')
const name = z.string().min(1).max(200)
const side = z.enum(['top', 'right', 'bottom', 'left'])
const colors = z.object({ dark1: hex, light1: hex, dark2: hex, light2: hex, accent1: hex, accent2: hex, accent3: hex, accent4: hex, accent5: hex, accent6: hex, hyperlink: hex, followedHyperlink: hex }).partial().strict()
const shadow = z.object({ x: z.number().min(-500).max(500), y: z.number().min(-500).max(500), blur: z.number().min(0).max(500), color: hex, opacity: z.number().min(0).max(1) }).strict()
const glow = z.object({ radius: z.number().min(0).max(500), color: hex }).strict()
const pct = z.number().min(0).max(200).describe('100 = unchanged')
export const effectsSchema = z.object({
  brightness: pct, contrast: pct, saturation: pct, grayscale: z.boolean(), sepia: z.boolean(), opacity: z.number().min(0).max(1),
  cornerRadius: z.number().min(0).max(5000), softEdges: z.number().min(0).max(5000), shadow: shadow.nullable(), glow: glow.nullable(), reflection: z.boolean(),
  gradient: z.object({ from: hex, to: hex, angle: z.number().min(-360).max(360) }).strict().nullable().describe('Shape fill'), flipH: z.boolean(), flipV: z.boolean(),
  recolor: z.object({ dark: hex, light: hex }).strict().nullable().describe('Picture duotone'), shape: name.nullable().describe('Crop picture to a shape kind, e.g. ellipse')
}).partial().strict()

export const designSchema = z.object({
  action: z.enum(['list', 'theme', 'page_borders', 'cover', 'remove_cover', 'blank_page']),
  theme: name.optional().describe('Built-in theme name; omit to change only colors or fonts of the current theme'),
  colors: colors.optional(), fonts: z.object({ heading: name, body: name }).partial().strict().optional(),
  borders: z.object({ style: z.string().regex(/^[a-zA-Z]{1,40}$/).default('single').describe('Word line style: single, double, thick, dotted, dashed, triple, wave, thinThickSmallGap ...'), width: z.number().min(0.25).max(12).default(0.5), color: hex.default('#000000'), space: z.number().min(0).max(31).default(24), sides: z.array(side).min(1).max(4).default(['top', 'right', 'bottom', 'left']), shadow: z.boolean().default(false), offsetFrom: z.enum(['page', 'text']).default('page'), display: z.enum(['allPages', 'firstPage', 'notFirstPage']).default('allPages') }).strict().nullable().optional().describe('null removes the borders'),
  section: name.optional().describe('Only this section id; default whole document'),
  cover: name.optional(), title: z.string().max(1000).optional(), subtitle: z.string().max(1000).optional(), author: z.string().max(200).optional(), date: z.string().max(200).optional()
})

/** `anchor` comes from schemas.ts, which imports this file. */
export const graphicsSchema = <T extends z.ZodType>(anchor: T) => z.object({
  action: z.enum(['list', 'search_icons', 'icon', 'diagram', 'word_art', 'style', 'effects', 'text_effect', 'order']),
  target: anchor.optional(), update: z.boolean().default(false).describe('icon/diagram: change the one at target instead of inserting'),
  query: z.string().max(200).optional(), name: name.optional().describe('Icon name'), color: hex.optional(), strokeWidth: z.number().min(0.5).max(4).optional(), size: z.number().min(6).max(1000).optional().describe('Icon size or WordArt font size in points'),
  layout: z.enum(['process', 'chevrons', 'cycle', 'hierarchy', 'pyramid', 'list', 'matrix', 'timeline', 'venn', 'radial']).optional(),
  text: z.string().max(20000).optional().describe('WordArt text, or diagram outline: one item per line, tab = one level deeper'),
  look: z.enum(['filled', 'soft', 'outline']).optional().describe('Diagram look'), multicolor: z.boolean().optional(), width: z.number().min(40).max(2000).optional(), height: z.number().min(30).max(2000).optional(), alt: z.string().max(2000).optional(),
  style: name.optional().describe('Style id from list'), effects: effectsSchema.optional(),
  shadow: z.boolean().optional(), outline: hex.nullable().optional(), glow: hex.nullable().optional(),
  move: z.enum(['forward', 'backward', 'toFront', 'toBack']).optional()
})
