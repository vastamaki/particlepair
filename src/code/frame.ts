import { rsDecode, rsEncode } from "./rs";

// The framed payload. 10 data bytes, then 10 Reed–Solomon parity bytes: 20 bytes, 160 bits.
//
//   [0..7]   the challenge id, 8 random bytes from the server. It is only a public handle on a
//            sign-in request that lives a minute: claiming the session also takes the secret the
//            asking tab never shows, so the id needs to be unguessable for that minute, not forever.
//   [8..9]   CRC-16/CCITT-FALSE of bytes 0..7
//   [10..19] parity: corrects 5 wrong bytes, or 10 known-unreliable ones, or a mix (2e + E ≤ 10)
//
// There is no header: the disc's pilot wave says which way up the code is (layout.ts).

export const ID_BYTES = 8;
const DATA_BYTES = ID_BYTES + 2;
const PARITY_BYTES = 10;
export const CODE_BYTES = DATA_BYTES + PARITY_BYTES;
export const CODE_BITS = CODE_BYTES * 8;

function crc16(bytes: Uint8Array) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** The 20-byte codeword for a challenge id. */
export function encodeFrame(id: Uint8Array): Uint8Array {
  if (id.length !== ID_BYTES) throw new RangeError(`id must be ${ID_BYTES} bytes`);
  const data = new Uint8Array(DATA_BYTES);
  data.set(id, 0);
  const crc = crc16(id);
  data[ID_BYTES] = crc >> 8;
  data[ID_BYTES + 1] = crc & 0xff;
  return rsEncode(data, PARITY_BYTES);
}

/** Bits of a codeword, most significant bit of each byte first, as +1 / -1. */
export function frameBits(code: Uint8Array): Int8Array {
  const bits = new Int8Array(code.length * 8);
  for (let i = 0; i < bits.length; i++) bits[i] = ((code[i >> 3] as number) >> (7 - (i & 7))) & 1 ? 1 : -1;
  return bits;
}

function checkData(data: Uint8Array): Uint8Array | null {
  const crc = crc16(data.subarray(0, ID_BYTES));
  if (data[ID_BYTES] !== crc >> 8 || data[ID_BYTES + 1] !== (crc & 0xff)) return null;
  return data.slice(0, ID_BYTES);
}

/**
 * Turns soft bits (positive means 1, the size is the confidence) back into the id, or null.
 * Tries plain error correction first, then marks the least confident bytes as erasures, which
 * doubles what the parity can fix when the doubt is in the right place.
 */
export function decodeSoft(soft: ArrayLike<number>): Uint8Array | null {
  if (soft.length !== CODE_BITS) throw new RangeError(`expected ${CODE_BITS} soft bits`);
  const bytes = new Uint8Array(CODE_BYTES);
  const doubt: { at: number; confidence: number }[] = [];
  for (let b = 0; b < CODE_BYTES; b++) {
    let value = 0;
    let least = Number.POSITIVE_INFINITY;
    for (let j = 0; j < 8; j++) {
      const s = soft[b * 8 + j] as number;
      value = (value << 1) | (s > 0 ? 1 : 0);
      least = Math.min(least, Math.abs(s));
    }
    bytes[b] = value;
    doubt.push({ at: b, confidence: least });
  }
  const plain = rsDecode(bytes, PARITY_BYTES);
  const id = plain && checkData(plain);
  if (id) return id;
  doubt.sort((a, b) => a.confidence - b.confidence);
  // never all the parity as erasures: with none left to check, any guess would decode
  for (let erase = 2; erase <= PARITY_BYTES - 2; erase += 2) {
    const fixed = rsDecode(
      bytes,
      PARITY_BYTES,
      doubt.slice(0, erase).map((d) => d.at),
    );
    const found = fixed && checkData(fixed);
    if (found) return found;
  }
  return null;
}

export const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{11}$/.test(text)) return null;
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/**
 * A short text as an id: its UTF-8 bytes, padded with zeros. An id is 8 bytes, so that is 8
 * letters of plain English, fewer of most other scripts. Throws on a longer one, or one with a
 * zero character in it.
 */
export function textToId(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > ID_BYTES || bytes.includes(0))
    throw new RangeError(`a text carried as an id is at most ${ID_BYTES} bytes of UTF-8, with no zero character`);
  const id = new Uint8Array(ID_BYTES);
  id.set(bytes);
  return id;
}

/** The text an id was made from by `textToId`, or null if the id is not such a text. */
export function idToText(id: Uint8Array): string | null {
  let length = id.length;
  while (length > 0 && id[length - 1] === 0) length--;
  if (id.subarray(0, length).includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(id.subarray(0, length));
  } catch {
    return null;
  }
}
