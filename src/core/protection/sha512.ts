/**
 * SHA-512 of short messages, for password hashing with 100,000 rounds. One WebCrypto call per round costs far
 * more than the hash itself, so this is about 20 times faster. 64-bit words are kept as two 32-bit halves.
 */
const K = new Uint32Array(160), H = new Uint32Array(16)
{
  // The round constants are the fractional parts of cube (K) and square (H) roots of the first primes.
  const root = (n: bigint, k: bigint): bigint => { let x = 1n << 80n; for (;;) { const y = ((k - 1n) * x + n / x ** (k - 1n)) / k; if (y >= x) return x; x = y } }
  let i = 0
  for (let p = 2; i < 80; p++) {
    let prime = true
    for (let d = 2; d * d <= p; d++) if (p % d === 0) { prime = false; break }
    if (!prime) continue
    const put = (to: Uint32Array, v: bigint) => { to[2 * i] = Number(v >> 32n & 0xffffffffn); to[2 * i + 1] = Number(v & 0xffffffffn) }
    if (i < 8) put(H, root(BigInt(p) << 128n, 2n))
    put(K, root(BigInt(p) << 192n, 3n)); i++
  }
}
export function sha512(message: Uint8Array): Uint8Array {
  const length = Math.ceil((message.length + 17) / 128) * 128, data = new Uint8Array(length), view = new DataView(data.buffer)
  data.set(message); data[message.length] = 0x80; view.setUint32(length - 4, message.length * 8)
  const s = H.slice(), w = new Uint32Array(160), v = new Uint32Array(16)
  for (let at = 0; at < length; at += 128) {
    for (let i = 0; i < 32; i++) w[i] = view.getUint32(at + i * 4)
    for (let i = 32; i < 160; i += 2) {
      const ah = w[i - 30], al = w[i - 29], bh = w[i - 4], bl = w[i - 3]
      const h0 = (ah >>> 1 | al << 31) ^ (ah >>> 8 | al << 24) ^ ah >>> 7, l0 = (al >>> 1 | ah << 31) ^ (al >>> 8 | ah << 24) ^ (al >>> 7 | ah << 25)
      const h1 = (bh >>> 19 | bl << 13) ^ (bl >>> 29 | bh << 3) ^ bh >>> 6, l1 = (bl >>> 19 | bh << 13) ^ (bh >>> 29 | bl << 3) ^ (bl >>> 6 | bh << 26)
      const lo = w[i - 31] + (l0 >>> 0) + w[i - 13] + (l1 >>> 0)
      w[i + 1] = lo; w[i] = w[i - 32] + h0 + w[i - 14] + h1 + Math.floor(lo / 0x100000000)
    }
    v.set(s)
    for (let i = 0; i < 160; i += 2) {
      const eh = v[8], el = v[9], ah = v[0], al = v[1]
      const h1 = (eh >>> 14 | el << 18) ^ (eh >>> 18 | el << 14) ^ (el >>> 9 | eh << 23), l1 = (el >>> 14 | eh << 18) ^ (el >>> 18 | eh << 14) ^ (eh >>> 9 | el << 23)
      const ch = eh & v[10] ^ ~eh & v[12], cl = el & v[11] ^ ~el & v[13]
      const t1l = v[15] + (l1 >>> 0) + (cl >>> 0) + K[i + 1] + w[i + 1], t1h = (v[14] + h1 + ch + K[i] + w[i] + Math.floor(t1l / 0x100000000)) >>> 0
      const h0 = (ah >>> 28 | al << 4) ^ (al >>> 2 | ah << 30) ^ (al >>> 7 | ah << 25), l0 = (al >>> 28 | ah << 4) ^ (ah >>> 2 | al << 30) ^ (ah >>> 7 | al << 25)
      const mh = ah & v[2] ^ ah & v[4] ^ v[2] & v[4], ml = al & v[3] ^ al & v[5] ^ v[3] & v[5]
      const t2l = (l0 >>> 0) + (ml >>> 0), t2h = h0 + mh + Math.floor(t2l / 0x100000000)
      v.copyWithin(2, 0, 14)
      const dl = v[9] + (t1l >>> 0); v[9] = dl; v[8] = v[8] + t1h + Math.floor(dl / 0x100000000)
      const nl = (t1l >>> 0) + (t2l >>> 0); v[1] = nl; v[0] = t1h + t2h + Math.floor(nl / 0x100000000)
    }
    for (let i = 0; i < 16; i += 2) { const lo = s[i + 1] + v[i + 1]; s[i + 1] = lo; s[i] = s[i] + v[i] + Math.floor(lo / 0x100000000) }
  }
  const out = new Uint8Array(64), o = new DataView(out.buffer)
  s.forEach((x, i) => o.setUint32(i * 4, x))
  return out
}
