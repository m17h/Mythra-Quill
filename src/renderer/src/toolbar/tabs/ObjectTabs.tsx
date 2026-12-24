/** Contextual Picture Format / Shape Format / Chart Format tab for the selected object. */
import { useState, type JSX } from 'react'
import {
  AlignCenterVertical, AlignHorizontalDistributeCenter, BringToFront, ChartColumn, Contrast, Crop, ImageDown, ImageUp, Maximize2, MoveHorizontal, Paintbrush, PaintBucket, Palette, PenLine,
  RotateCcw, RotateCw, ScanText, SendToBack, Shapes, Sparkles, SquareDashedMousePointer, Blend, TextCursorInput, AlignVerticalJustifyCenter, WrapText, Workflow, CaseSensitive
} from 'lucide-react'
import { run } from '@renderer/commands/registry'
import { selectedObject } from '@renderer/commands/actions/common'
import { editingState } from '@renderer/commands/focus'
import { hasShapeText } from '@renderer/editor/picture'
import { isOpenKind } from '@core/model/shapeGeometry'
import { useObjectMode } from '@renderer/editor/nodeviews/objects'
import { useSettings } from '@renderer/state/settings'
import { formatLength, parseLength } from '@renderer/util/units'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { useLive } from '../commandState'
import { RButton, RColor, RDropdown, RSpin, RSplit, RStack } from '../controls'
import { CorrectionsPopup, EffectsPopup, GradientPopup, ObjectStylesGallery, RecolorPopup, ShapesGallery, TransparencyPopup, WordArtPopup } from '../visualGalleries'
import * as menus from '../menus'
import * as vm from '../visualMenus'

/** One attribute of the selected object as a primitive: typing elsewhere renders nothing. */
const useAttr = <T extends string | number | boolean | null | undefined>(read: (a: Record<string, unknown>, type: string) => T, none: T): T => useLive(() => { const o = selectedObject(editingState()); return o ? read(o.node.attrs, o.node.type.name) : none })

export function ArrangeButtons(): JSX.Element {
  return <RStack>
    <RSplit icon={BringToFront} label="Bring Forward" command="picture.stack" arg="forward" showLabel items={() => vm.stackMenu('forward')} />
    <RSplit icon={SendToBack} label="Send Backward" command="picture.stack" arg="backward" showLabel items={() => vm.stackMenu('backward')} />
    <RDropdown icon={AlignCenterVertical} label="Align" showLabel items={vm.alignMenu} title="Align the selected objects. Shift+click selects several." />
  </RStack>
}
function SizeGroup({ image }: { image: boolean }): JSX.Element {
  const unit = useSettings(s => s.unit), w = useAttr(a => Number(a.width) || 0, 0), h = useAttr(a => Number(a.height) || 0, 0), [lock, setLock] = useState(image), step = unit === 'cm' ? 72 / 25.4 : unit === 'in' ? 7.2 : 6
  const spin = (label: string, value: number, make: (v: number) => { width: number; height: number }) => <RSpin label={label} value={value} step={step} format={pt => formatLength(pt, unit)} parse={s => parseLength(s, unit)} min={1} max={1584} disabled={!w} onCommit={v => { if (Math.abs(v - value) > 0.05) run('picture.size', make(v)) }} />
  return <RGroup label="Size" icon={Maximize2} priority={-1} launcher="picture.layout">
    {image && <RSplit icon={Crop} label="Crop" command="picture.crop" large items={vm.cropMenu} />}
    <RStack className="rb-spin-stack">
      {spin('Height', h, v => ({ height: v, width: lock && h ? v * w / h : w }))}
      {spin('Width', w, v => ({ width: v, height: lock && w ? v * h / w : h }))}
      <label className="rb-check" title="Keep the proportions when one side changes" onMouseDown={e => e.preventDefault()}><input type="checkbox" checked={lock} onChange={e => setLock(e.target.checked)} />Lock aspect ratio</label>
    </RStack>
  </RGroup>
}
function Arrange({ positioned }: { positioned: boolean }): JSX.Element {
  return <RGroup label="Arrange" icon={BringToFront} priority={-1} compact>
    {positioned && <RDropdown icon={MoveHorizontal} label="Position" large items={menus.positionMenu} />}
    <RDropdown icon={WrapText} label="Wrap Text" large items={menus.wrapMenu} />
    {positioned && <><RDropdown icon={RotateCw} label="Rotate" large items={vm.rotateMenu} /><ArrangeButtons /></>}
  </RGroup>
}
const AltText = (): JSX.Element => <RGroup label="Accessibility" icon={ScanText} compact><RButton icon={ScanText} label="Alt Text" command="picture.altText" large /></RGroup>

function PictureTab(): JSX.Element {
  const source = useAttr(a => (a.source as { kind?: string } | null)?.kind ?? null, null), border = useAttr(a => (a.border as { color?: string } | null)?.color ?? null, null)
  return <>
    {source && <RGroup label={source === 'icon' ? 'Icon' : 'Diagram'} icon={source === 'icon' ? Palette : Workflow} priority={-1} compact>
      <RButton icon={source === 'icon' ? Shapes : Workflow} label={source === 'icon' ? 'Change Icon' : 'Edit Diagram'} command="picture.editSource" large />
      {source === 'icon' && <RStack><RColor icon={PaintBucket} label="Icon Color" command="picture.iconColor" initial="#156082" noneLabel="Automatic" /><RDropdown icon={PenLine} label="Line Weight" showLabel items={vm.iconWeightMenu} /></RStack>}
    </RGroup>}
    <RGroup label="Adjust" icon={Contrast} priority={-1} compact>
      <RDropdown icon={Contrast} label="Corrections" large popup={() => <CorrectionsPopup />} />
      <RDropdown icon={Palette} label="Color" large popup={() => <RecolorPopup />} />
      <RDropdown icon={Blend} label="Transparency" large popup={() => <TransparencyPopup />} />
      <RStack>
        <RButton icon={ImageDown} label="Compress Pictures" command="picture.compress" showLabel />
        <RButton icon={ImageUp} label="Change Picture" command="picture.change" showLabel />
        <RButton icon={RotateCcw} label="Reset Picture" command="picture.reset" showLabel />
      </RStack>
    </RGroup>
    <RGroup label="Picture Styles" icon={Paintbrush} priority={-1} gallery launcher="picture.format"><ObjectStylesGallery type="image" />
      <RStack>
        <div className="rb-color-row"><RColor key={border ?? ''} icon={PenLine} label="Picture Border" command="picture.border" initial={border ?? '#000000'} noneLabel="No Outline" /><RDropdown label="Lines" showLabel title="Border weight and dashes" items={() => vm.outlineMenu(false)} /></div>
        <RDropdown icon={Sparkles} label="Picture Effects" showLabel popup={() => <EffectsPopup />} />
      </RStack>
    </RGroup>
    <AltText /><Arrange positioned /><SizeGroup image />
  </>
}
function ShapeTab(): JSX.Element {
  const open = useAttr(a => isOpenKind(String(a.kind)), false), text = useAttr(a => hasShapeText(String(a.kind)), true), editing = useObjectMode(s => s.editingText)
  const fill = useAttr(a => String(a.fill), ''), stroke = useAttr(a => String(a.stroke), ''), hex = (c: string, d: string) => /^#[0-9a-f]{6}$/i.test(c) ? c : d
  return <>
    <RGroup label="Insert Shapes" icon={Shapes} priority={-1} compact>
      <RDropdown icon={Shapes} label="Shapes" large popup={() => <ShapesGallery />} />
      <RStack>
        <RDropdown icon={SquareDashedMousePointer} label="Change Shape" showLabel disabled={open} popup={() => <ShapesGallery command="picture.changeShape" closed />} />
        <RButton icon={TextCursorInput} label="Edit Text" command="picture.editText" active={editing} disabled={!text} showLabel />
      </RStack>
    </RGroup>
    <RGroup label="Shape Styles" icon={Paintbrush} priority={-1} gallery launcher="picture.format"><ObjectStylesGallery type="shape" />
      <RStack>
        <div className="rb-color-row"><RColor key={fill} icon={PaintBucket} label="Shape Fill" command="picture.fill" initial={hex(fill, '#156082')} noneLabel="No Fill" /><RDropdown label="Gradient" showLabel disabled={open} popup={() => <GradientPopup />} /></div>
        <div className="rb-color-row"><RColor key={stroke} icon={PenLine} label="Shape Outline" command="picture.border" initial={hex(stroke, '#0e2841')} noneLabel="No Outline" /><RDropdown label="Lines" showLabel title="Outline weight, dashes and arrows" items={() => vm.outlineMenu(open)} /></div>
        <RDropdown icon={Sparkles} label="Shape Effects" showLabel popup={() => <EffectsPopup />} />
      </RStack>
    </RGroup>
    {text && <RGroup label="Text" icon={CaseSensitive} compact>
      <RDropdown icon={CaseSensitive} label="WordArt Styles" large popup={() => <WordArtPopup command="picture.textArt" />} />
      <RStack>
        <RDropdown icon={AlignVerticalJustifyCenter} label="Align Text" showLabel items={vm.textAlignMenu} />
        <RButton icon={AlignHorizontalDistributeCenter} label="Text Margins" command="picture.format" arg="text" showLabel />
      </RStack>
    </RGroup>}
    <AltText /><Arrange positioned /><SizeGroup image={false} />
  </>
}
function ChartTab(): JSX.Element {
  return <>
    <RGroup label="Data" icon={ChartColumn} priority={-1} compact><RButton icon={ChartColumn} label="Edit Data" command="picture.editSource" large /></RGroup>
    <AltText /><Arrange positioned={false} /><SizeGroup image={false} />
  </>
}
export function ObjectFormatTab(): JSX.Element | null {
  const kind = useAttr((_a, type) => type, null)
  return kind === 'image' ? <PictureTab /> : kind === 'chart' ? <ChartTab /> : kind === 'shape' ? <ShapeTab /> : null
}
