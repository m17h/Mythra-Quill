/**
 * Units. ALL model lengths are in typographic points (1pt = 1/72 inch) unless a field says otherwise.
 * OOXML uses twips (1/20 pt), half-points (font sizes) and EMUs (1/914400 inch); convert only at IO boundaries.
 * The renderer draws at 96 CSS px per inch at zoom 1, so 1pt = 4/3 px.
 */
export const PX_PER_PT = 96 / 72
export const PT_PER_INCH = 72
export const PT_PER_CM = 72 / 2.54

export const ptToPx = (pt: number): number => pt * PX_PER_PT
export const pxToPt = (px: number): number => px / PX_PER_PT
export const ptToTwips = (pt: number): number => Math.round(pt * 20)
export const twipsToPt = (twips: number): number => twips / 20
export const ptToHalfPoints = (pt: number): number => Math.round(pt * 2)
export const halfPointsToPt = (hp: number): number => hp / 2
export const EMU_PER_PT = 12700
export const ptToEmu = (pt: number): number => Math.round(pt * EMU_PER_PT)
export const emuToPt = (emu: number): number => emu / EMU_PER_PT
export const inchToPt = (inch: number): number => inch * PT_PER_INCH
export const ptToInch = (pt: number): number => pt / PT_PER_INCH
export const cmToPt = (cm: number): number => cm * PT_PER_CM
export const ptToCm = (pt: number): number => pt / PT_PER_CM

/** Named paper sizes, portrait width x height in points. */
export const PAPER_SIZES = {
  letter: { label: 'Letter', width: 612, height: 792 },
  legal: { label: 'Legal', width: 612, height: 1008 },
  tabloid: { label: 'Tabloid', width: 792, height: 1224 },
  executive: { label: 'Executive', width: 522, height: 756 },
  a3: { label: 'A3', width: 841.89, height: 1190.55 },
  a4: { label: 'A4', width: 595.28, height: 841.89 },
  a5: { label: 'A5', width: 419.53, height: 595.28 },
  b5: { label: 'B5 (JIS)', width: 515.91, height: 728.5 }
} as const
export type PaperSize = keyof typeof PAPER_SIZES

/** Find the named paper size for given dimensions (either orientation), within 1pt. */
export function paperSizeFor(width: number, height: number): PaperSize | null {
  const [w, h] = width <= height ? [width, height] : [height, width]
  for (const [id, size] of Object.entries(PAPER_SIZES)) if (Math.abs(size.width - w) < 1 && Math.abs(size.height - h) < 1) return id as PaperSize
  return null
}

/** Margin presets (Word's Layout > Margins gallery), in points. */
export const MARGIN_PRESETS = {
  normal: { label: 'Normal', top: 72, bottom: 72, left: 72, right: 72 },
  narrow: { label: 'Narrow', top: 36, bottom: 36, left: 36, right: 36 },
  moderate: { label: 'Moderate', top: 72, bottom: 72, left: 54, right: 54 },
  wide: { label: 'Wide', top: 72, bottom: 72, left: 144, right: 144 },
  mirrored: { label: 'Mirrored', top: 72, bottom: 72, left: 90, right: 72 }
} as const
