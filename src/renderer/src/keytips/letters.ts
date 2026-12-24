/**
 * KeyTip letters. Controls that exist in Word keep Word's letters (so Alt, H, F, C works from memory);
 * everything else gets free letters from its own name, so groups added later need nothing here.
 */

/** Tabs, File and title-bar controls (first level). */
export const TOP_LETTERS: Record<string, string> = {
  File: 'F', Home: 'H', Insert: 'N', Design: 'G', Layout: 'P', References: 'S', Mailings: 'M', Review: 'R', View: 'W', Developer: 'L', Outlining: 'O',
  'Table Design': 'JT', 'Table Layout': 'JL', 'Picture Format': 'JP', 'Shape Format': 'JD', 'Chart Design': 'JC', 'Collapse the ribbon': 'ZR', 'Pin the ribbon': 'ZR', 'Search commands': 'Q', Claude: 'C', 'Customize Quick Access Toolbar': '0'
}
/** Word's letters by tab, then by the control's name. */
const WORD: Record<string, Record<string, string>> = {
  home: {
    Paste: 'V', Cut: 'X', Copy: 'C', 'Format Painter': 'FP', Font: 'FF', 'Font Size': 'FS', 'Increase Font Size': 'FG', 'Decrease Font Size': 'FK', 'Change Case': '7', 'Clear All Formatting': 'E',
    Bold: '1', Italic: '2', Underline: '3', Strikethrough: '4', Subscript: '5', Superscript: '6', 'Text Effects': 'FT', 'Text Highlight Color': 'I', 'Font Color': 'FC', 'Font settings': 'FN',
    Bullets: 'U', Numbering: 'N', 'Multilevel List': 'M', 'Decrease Indent': 'AO', 'Increase Indent': 'AI', Sort: 'SO', 'Show/Hide ¶': '8', 'Align Left': 'AL', Center: 'AC', 'Align Right': 'AR', Justify: 'AJ',
    'Line and Paragraph Spacing': 'K', Shading: 'H', Borders: 'B', 'Paragraph settings': 'PG', 'More styles': 'L', 'Styles settings': 'FY', Find: 'FD', Replace: 'R', Select: 'SL'
  },
  insert: {
    'Cover Page': 'V', 'Blank Page': 'NP', 'Page Break': 'B', Table: 'T', Pictures: 'P', Shapes: 'SH', Icons: 'NN', SmartArt: 'M', Chart: 'C', Link: 'I', Bookmark: 'K', 'Cross-reference': 'RF', Comment: 'L',
    Header: 'H', Footer: 'O', 'Page Number': 'NU', 'Text Box': 'X', 'Quick Parts': 'Q', WordArt: 'W', 'Drop Cap': 'RC', 'Signature Line': 'G', 'Date & Time': 'D', Object: 'J', Equation: 'E', Symbol: 'U'
  },
  design: { Themes: 'TH', 'Style Sets': 'S', Colors: 'TC', Fonts: 'TF', 'Paragraph Spacing': 'PS', Effects: 'TE', 'Set as Default': 'D', Watermark: 'PW', 'Page Color': 'PC', 'Page Borders': 'PB' },
  layout: {
    Margins: 'M', Orientation: 'O', Size: 'SZ', Columns: 'J', Breaks: 'B', 'Line Numbers': 'LN', Hyphenation: 'H', 'Page Setup settings': 'SP', Left: 'IL', Right: 'IR', Before: 'SB', After: 'SA', 'Paragraph settings': 'PG',
    Position: 'PO', 'Wrap Text': 'TW', 'Bring Forward': 'AF', 'Send Backward': 'AE', 'Selection Pane': 'AP', Align: 'AA', Group: 'G', Rotate: 'AY'
  },
  references: {
    'Table of Contents': 'T', 'Add Text': 'A', 'Update Table': 'U', 'Insert Footnote': 'F', 'Insert Endnote': 'E', 'Next Footnote': 'O', 'Show Notes': 'H', 'Insert Citation': 'C', 'Manage Sources': 'M', Style: 'L', Bibliography: 'B',
    'Insert Caption': 'P', 'Insert Table of Figures': 'G', 'Cross-reference': 'RF', 'Mark Entry': 'N', 'Insert Index': 'X', 'Update Index': 'D', 'Mark Citation': 'I', 'Insert Table of Authorities': 'RT'
  },
  review: {
    'Spelling & Grammar': 'S', Editor: 'S', Thesaurus: 'E', 'Word Count': 'W', 'Read Aloud': 'R', 'Check Accessibility': 'A1', Translate: 'L', Language: 'U', 'New Comment': 'C', Delete: 'D', 'Show Comments': 'H2',
    'Track Changes': 'G', 'Display for Review': 'TD', 'Show Markup': 'TM', 'Reviewing Pane': 'TP', Accept: 'A2', Reject: 'J', Compare: 'M', 'Restrict Editing': 'PE'
  },
  view: {
    'Read Mode': 'F', 'Print Layout': 'P', 'Web Layout': 'L', Outline: 'U', Draft: 'E', 'Focus Mode': 'O', Ruler: 'R', Gridlines: 'G', 'Navigation Pane': 'K', Zoom: 'Q', '100%': 'J', 'One Page': '1', 'Multiple Pages': '2', 'Page Width': 'I',
    'New Window': 'N', 'Arrange All': 'A', Split: 'S', 'View Side by Side': 'B', 'Synchronous Scrolling': 'VS', 'Switch Windows': 'W', Macros: 'M'
  },
  tableDesign: { 'Header Row': 'A', 'Total Row': 'T', 'Banded Rows': 'R', 'First Column': 'M', 'Last Column': 'N', 'Banded Columns': 'U', Shading: 'H', Borders: 'B' },
  tableLayout: {
    'Select Table': 'K', Properties: 'O', Delete: 'D', 'Insert Above': 'A', 'Insert Below': 'BE', 'Insert Left': 'L', 'Insert Right': 'R', 'Merge Cells': 'M', 'Split Cells': 'P', AutoFit: 'F', Height: 'H', Width: 'W', 'Distribute Columns': 'UC',
    'Text Direction': 'G', 'Repeat Header Rows': 'J', 'Convert to Text': 'V', Formula: 'UL', Sort: 'SO'
  },
  pictureFormat: { Corrections: 'R', Color: 'I', 'Artistic Effects': 'X', Compress: 'M', 'Reset Picture': 'Q', 'Alt Text': 'AT', Position: 'PO', 'Wrap Text': 'TW', 'Bring Forward': 'AF', 'Send Backward': 'AE', Align: 'AA', Group: 'G', Rotate: 'AY', Crop: 'V', Height: 'H', Width: 'W' },
  outlining: { Promote: 'Q', Demote: 'W', 'Promote to Heading 1': 'H', 'Demote to Body Text': 'V', 'Move Up': 'A', 'Move Down': 'N', Expand: 'X', Collapse: 'S', 'Show Level': 'L', 'Outline Level': 'O', 'Close Outline View': 'C' },
  backstage: { Info: 'I', New: 'N', Open: 'O', Save: 'S', 'Save As': 'A', Export: 'E', Print: 'P', Close: 'C', Options: 'T', 'Back to document': 'B', Share: 'H', Account: 'D' }
}
/** Split buttons where Word's letter runs the button; for the rest it opens the menu. */
export const MAIN_PART = new Set(['Underline', 'Find', 'Next Footnote'])

export const wordLetters = (tab: string, label: string): string | undefined => WORD[tab]?.[label]

const clashes = (code: string, taken: Iterable<string>): boolean => { for (const t of taken) if (t.startsWith(code) || code.startsWith(t)) return true; return false }

/**
 * One code per name, in order. Codes are unique and none is the start of another, so a sequence is never
 * ambiguous. `fixed` gives the preferred code; duplicates and clashes fall back to letters of the name.
 */
export function assignLetters(names: string[], fixed: (name: string) => string | undefined): string[] {
  const out: string[] = names.map(() => ''), taken = new Set<string>()
  names.forEach((n, i) => { const f = fixed(n); if (f && !clashes(f, taken)) { out[i] = f; taken.add(f) } })
  names.forEach((name, i) => {
    if (out[i]) return
    const letters = [...name.normalize('NFD').toUpperCase().replace(/[^A-Z0-9 ]/g, '')].filter(c => c !== ' ')
    const initials = name.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean).map(w => w[0])
    const options: string[] = [...initials.slice(0, 1), ...(initials.length > 1 ? [initials[0] + initials[1]] : [])]
    const first = letters[0] ?? 'Y'
    for (const c of letters.slice(1)) options.push(first + c)
    for (const a of ['Y', 'Z', first, ...'XWVUTSRQPONMLKJIHGFEDCBA']) for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789') options.push(a + c)
    const code = options.find(o => !clashes(o, taken)) ?? ''
    out[i] = code
    if (code) taken.add(code)
  })
  return out
}
