/** RTF text encodings: font charset -> code page -> TextDecoder label. */
const CHARSETS: Record<number, number> = { 0: 1252, 2: 42, 77: 10000, 78: 932, 79: 949, 80: 936, 81: 950, 83: 1253, 84: 1255, 85: 1256, 86: 1254, 87: 874, 88: 1250, 89: 1251, 128: 932, 129: 949, 130: 1361, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250, 254: 437, 255: 850 }
const LABELS: Record<number, string> = { 708: 'windows-1256', 866: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1361: 'euc-kr', 10000: 'macintosh', 10007: 'x-mac-cyrillic', 54936: 'gb18030', 65001: 'utf-8' }
/** DOS code pages have no TextDecoder label: upper half of 437 and 850. */
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0'
const decoders = new Map<number, InstanceType<typeof TextDecoder> | null>()
export const codePageForCharset = (charset: number, fallback: number): number => charset === 1 ? fallback : CHARSETS[charset] ?? fallback
export function decodeBytes(bytes: number[], codePage: number): string {
  if (codePage === 42) return String.fromCharCode(...bytes.map(b => b < 0x20 ? b : 0xf000 + b)) // Symbol fonts: private use area, like Word
  if (codePage === 437 || codePage === 850) { const upper = codePage === 437 ? CP437 : CP850; return bytes.map(b => b < 128 ? String.fromCharCode(b) : upper[b - 128]).join('') }
  let decoder = decoders.get(codePage)
  if (decoder === undefined) {
    try { decoder = new TextDecoder(LABELS[codePage] ?? `windows-${codePage}`) } catch { decoder = null }
    decoders.set(codePage, decoder)
  }
  return (decoder ?? new TextDecoder('windows-1252')).decode(new Uint8Array(bytes))
}
