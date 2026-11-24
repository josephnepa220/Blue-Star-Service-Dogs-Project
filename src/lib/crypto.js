// @ts-check
// PIN hashing with PBKDF2-HMAC-SHA256.
// The browser's Web Crypto is used when it exists (https and localhost). On a
// plain-http local network address (tablet mode) Web Crypto is missing, so an
// identical pure-JavaScript version runs instead. Both give the same result,
// so a PIN set in one mode still works in the other.

export const PIN_ITERATIONS = 100000;
const enc = new TextEncoder();

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const W = new Uint32Array(64);

/** Processes one 16-word block into state (8 words), in place. @param {Uint32Array} st @param {Uint32Array} block */
function compress(st, block) {
  for (let i = 0; i < 16; i++) W[i] = block[i];
  for (let i = 16; i < 64; i++) {
    const a = W[i - 15];
    const b = W[i - 2];
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  let a = st[0]; let b = st[1]; let c = st[2]; let d = st[3];
  let e = st[4]; let f = st[5]; let g = st[6]; let h = st[7];
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = (e & f) ^ (~e & g);
    const t1 = (h + S1 + ch + K[i] + W[i]) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (S0 + maj) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0;
    d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  st[0] = (st[0] + a) | 0; st[1] = (st[1] + b) | 0; st[2] = (st[2] + c) | 0; st[3] = (st[3] + d) | 0;
  st[4] = (st[4] + e) | 0; st[5] = (st[5] + f) | 0; st[6] = (st[6] + g) | 0; st[7] = (st[7] + h) | 0;
}

/**
 * Hashes `data` starting from `state`, as if `prefixLen` bytes were already processed.
 * @param {Uint32Array} state @param {Uint8Array} data @param {number} prefixLen
 * @returns {Uint32Array} digest words
 */
function finish(state, data, prefixLen) {
  const st = new Uint32Array(state);
  const total = prefixLen + data.length;
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const bits = total * 8;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor(bits / 0x100000000));
  dv.setUint32(padded.length - 4, bits >>> 0);
  const block = new Uint32Array(16);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) block[i] = dv.getUint32(off + i * 4);
    compress(st, block);
  }
  return st;
}

/** @param {Uint32Array} words @returns {Uint8Array} */
function wordsToBytes(words) {
  const out = new Uint8Array(words.length * 4);
  const dv = new DataView(out.buffer);
  words.forEach((w, i) => dv.setUint32(i * 4, w));
  return out;
}

/** SHA-256 of bytes. @param {Uint8Array} bytes */
export function sha256(bytes) {
  return wordsToBytes(finish(new Uint32Array(IV), bytes, 0));
}

/**
 * PBKDF2-HMAC-SHA256 with a 32-byte output, in plain JavaScript.
 * @param {Uint8Array} password @param {Uint8Array} salt @param {number} iterations
 */
export function pbkdf2Js(password, salt, iterations) {
  const key = new Uint8Array(64);
  key.set(password.length > 64 ? sha256(password) : password);
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) { ipad[i] = key[i] ^ 0x36; opad[i] = key[i] ^ 0x5c; }
  const toBlock = (/** @type {Uint8Array} */ b) => {
    const dv = new DataView(b.buffer, b.byteOffset, 64);
    return Uint32Array.from({ length: 16 }, (_, i) => dv.getUint32(i * 4));
  };
  const inner = new Uint32Array(IV); compress(inner, toBlock(ipad));
  const outer = new Uint32Array(IV); compress(outer, toBlock(opad));

  // U1 = HMAC(password, salt || 0x00000001)
  const msg = new Uint8Array(salt.length + 4);
  msg.set(salt);
  msg[msg.length - 1] = 1;
  let u = finish(outer, wordsToBytes(finish(inner, msg, 64)), 64);
  const t = new Uint32Array(u);

  // Later rounds hash exactly 32 bytes, so each is one block for inner and outer.
  const block = new Uint32Array(16);
  block[8] = 0x80000000;
  block[15] = (64 + 32) * 8;
  const st = new Uint32Array(8);
  for (let n = 1; n < iterations; n++) {
    for (let i = 0; i < 8; i++) block[i] = u[i];
    st.set(inner); compress(st, block);
    for (let i = 0; i < 8; i++) block[i] = st[i];
    st.set(outer); compress(st, block);
    u = st;
    for (let i = 0; i < 8; i++) t[i] ^= st[i];
  }
  return wordsToBytes(t);
}

/** @param {Uint8Array} bytes */
export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** @param {string} hex */
export function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Random bytes as hex. getRandomValues works on plain http too. @param {number} n */
export function randomHex(n = 16) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return toHex(b);
}

/**
 * Derives a hex hash for a secret (PIN or recovery code).
 * @param {string} secret @param {string} saltHex @param {number} [iterations]
 * @param {{forceJs?: boolean}} [opts]
 */
export async function hashSecret(secret, saltHex, iterations = PIN_ITERATIONS, { forceJs = false } = {}) {
  const pw = enc.encode(String(secret).normalize('NFKC'));
  const salt = fromHex(saltHex);
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (subtle && !forceJs) {
    try {
      const key = await subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']);
      const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
      return toHex(new Uint8Array(bits));
    } catch {
      // Fall through to the JavaScript version.
    }
  }
  return toHex(pbkdf2Js(pw, salt, iterations));
}

/** Compares two equal-length hex strings without stopping at the first difference. @param {string} a @param {string} b */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
