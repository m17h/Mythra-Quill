import type { JSX } from 'react'
import {
  Bold, Italic, Underline, Strikethrough, Subscript, Superscript, Baseline, Highlighter, CaseSensitive, Eraser, AArrowUp, AArrowDown,
  List, ListOrdered, ListTree, IndentDecrease, IndentIncrease, Pilcrow, TextAlignStart, TextAlignCenter, TextAlignEnd, TextAlignJustify,
  Paintbrush, ClipboardPaste, Scissors, Copy, Search, Replace, TextSelect, PaintBucket, Grid3x3, ArrowUpDown, Sparkles, ArrowDownAZ
} from 'lucide-react'
import { run } from '@renderer/commands/registry'
import { shortcutLabel, useUi } from '@renderer/state/ui'
import { RButton, RColor, RCombo, RDropdown, RRow, RSplit, RStack, RSep } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { StyleGallery, ListPopup } from '../galleries'
import { FONT_SIZES, useFonts } from '../fonts'
import * as menus from '../menus'
import { CaseUpper } from 'lucide-react'
import { TextEffectsPopup } from '../visualGalleries'
import { parseFontSize } from '@renderer/util/units'
import { toast } from '@renderer/state/ui'
import { useFormatting } from '../commandState'

/** Font name at the selection; re-renders only when it (or the font list) changes. */
function FontCombo(): JSX.Element {
  const family = useFormatting(f => f.fontFamily ?? '')
  const fonts = useFonts(s => s.fonts)
  const recent = useFonts(s => s.recent)
  return <RCombo label="Font" width={150} value={family} options={fonts} recent={recent} fontPreview onCommit={v => { useFonts.getState().useFont(v); run('format.fontFamily', v) }} />
}

function SizeCombo(): JSX.Element {
  const size = useFormatting(f => f.fontSize !== undefined ? String(f.fontSize) : '')
  return <RCombo label="Font Size" width={52} value={size} options={FONT_SIZES} onCommit={v => { const s = parseFontSize(v); if (s === null) toast('The number must be between 1 and 1638.'); else run('format.fontSize', s) }} />
}

export function HomeTab(): JSX.Element {
  const painter = useUi(s => Boolean(s.painter))
  return <>
    <RGroup label="Clipboard" icon={ClipboardPaste} priority={-1}>
      <RSplit icon={ClipboardPaste} label="Paste" command="edit.paste" large items={menus.pasteMenu} />
      <RStack>
        <RButton icon={Scissors} label="Cut" command="edit.cut" showLabel />
        <RButton icon={Copy} label="Copy" command="edit.copy" showLabel />
        <button type="button" className={`rb-btn ${painter ? 'active' : ''}`} aria-pressed={painter} title={`Format Painter (${shortcutLabel('Mod+Shift+C')} copies, ${shortcutLabel('Mod+Shift+V')} pastes)\nClick to copy formatting once; double-click to keep it on.`}
          onMouseDown={e => e.preventDefault()} onClick={e => { if (e.detail === 1) run('edit.formatPainter') }} onDoubleClick={() => { useUi.getState().set({ painter: null }); run('edit.formatPainter', 'sticky') }}>
          <Paintbrush size={16} strokeWidth={1.75} /><span className="rb-label">Format Painter</span>
        </button>
      </RStack>
    </RGroup>
    <RGroup label="Font" icon={Bold} priority={-1} launcher="format.font">
      <RStack>
        <RRow>
          <FontCombo />
          <SizeCombo />
          <RButton icon={AArrowUp} label="Increase Font Size" command="format.growFont" />
          <RButton icon={AArrowDown} label="Decrease Font Size" command="format.shrinkFont" />
          <RSep />
          <RDropdown icon={CaseSensitive} label="Change Case" items={menus.caseMenu} />
          <RButton icon={Eraser} label="Clear All Formatting" command="format.clear" />
        </RRow>
        <RRow>
          <RButton icon={Bold} label="Bold" command="format.bold" />
          <RButton icon={Italic} label="Italic" command="format.italic" />
          <RSplit icon={Underline} label="Underline" command="format.underline" items={menus.underlineMenu} />
          <RButton icon={Strikethrough} label="Strikethrough" command="format.strike" />
          <RButton icon={Subscript} label="Subscript" command="format.subscript" />
          <RButton icon={Superscript} label="Superscript" command="format.superscript" />
          <RSep />
          <RDropdown icon={Sparkles} label="Text Effects" title="Text Effects: shadow, outline and glow" popup={() => <TextEffectsPopup />} />
          <RDropdown icon={CaseUpper} label="Character Formatting" title="Caps, spacing and more" items={menus.effectsMenu} />
          <RColor icon={Highlighter} label="Text Highlight Color" command="format.highlight" initial="#FFFF00" noneLabel="No Color" palette="highlight" />
          <RColor icon={Baseline} label="Font Color" command="format.fontColor" initial="#C00000" noneLabel="Automatic" />
        </RRow>
      </RStack>
    </RGroup>
    <RGroup label="Paragraph" icon={Pilcrow} priority={-1} launcher="format.paragraph">
      <RStack>
        <RRow>
          <RSplit icon={List} label="Bullets" command="format.bullets" popup={() => <ListPopup kind="bullet" />} />
          <RSplit icon={ListOrdered} label="Numbering" command="format.numbering" popup={() => <ListPopup kind="ordered" />} />
          <RDropdown icon={ListTree} label="Multilevel List" popup={() => <ListPopup kind="multilevel" />} />
          <RSep />
          <RButton icon={IndentDecrease} label="Decrease Indent" command="format.decreaseIndent" />
          <RButton icon={IndentIncrease} label="Increase Indent" command="format.increaseIndent" />
          <RSep />
          <RButton icon={ArrowDownAZ} label="Sort" command="format.sort" title={'Sort\nAlphabetize the selected text or sort numerical data (paragraphs or table rows).'} />
          <RButton icon={Pilcrow} label="Show/Hide ¶" command="format.showMarks" />
        </RRow>
        <RRow>
          <RButton icon={TextAlignStart} label="Align Left" command="format.alignLeft" />
          <RButton icon={TextAlignCenter} label="Center" command="format.alignCenter" />
          <RButton icon={TextAlignEnd} label="Align Right" command="format.alignRight" />
          <RButton icon={TextAlignJustify} label="Justify" command="format.justify" />
          <RSep />
          <RDropdown icon={ArrowUpDown} label="Line and Paragraph Spacing" items={menus.lineSpacingMenu} />
          <RColor icon={PaintBucket} label="Shading" command="format.shading" initial="#F2F2F2" noneLabel="No Color" />
          <RSplit icon={Grid3x3} label="Borders" command="format.borderPreset" arg="bottom" items={menus.bordersMenu} />
        </RRow>
      </RStack>
    </RGroup>
    <RGroup label="Styles" icon={Paintbrush} priority={-1} gallery launcher="format.styles" className="rb-group-styles">
      <StyleGallery />
    </RGroup>
    <RGroup label="Editing" icon={Search}>
      <RStack>
        <RSplit icon={Search} label="Find" command="edit.find" showLabel items={menus.findMenu} />
        <RButton icon={Replace} label="Replace" command="edit.replace" showLabel />
        <RDropdown icon={TextSelect} label="Select" showLabel items={menus.selectMenu} />
      </RStack>
    </RGroup>
  </>
}
