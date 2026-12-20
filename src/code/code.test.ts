import { describe, expect, test } from "bun:test";
import {
  CODE_BITS,
  CODE_BYTES,
  decodeSoft,
  encodeFrame,
  frameBits,
  fromBase64Url,
  ID_BYTES,
  idToText,
  textToId,
  toBase64Url,
} from "./frame";
import { rsDecode, rsEncode } from "./rs";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randomBytes = (n: number, r: () => number) => Uint8Array.from({ length: n }, () => Math.floor(r() * 256));

function corrupt(code: Uint8Array, positions: number[], r: () => number) {
  const out = code.slice();
  for (const p of positions) out[p] = (out[p] as number) ^ (1 + Math.floor(r() * 255));
  return out;
}

function distinctPositions(count: number, n: number, r: () => number) {
  const set = new Set<number>();
  while (set.size < count) set.add(Math.floor(r() * n));
  return [...set];
}

describe("Reed–Solomon", () => {
  test("corrects up to nsym/2 errors, every time", () => {
    const r = rng(1);
    for (let trial = 0; trial < 400; trial++) {
      const data = randomBytes(20, r);
      const code = rsEncode(data, 16);
      const errors = Math.floor(r() * 9);
      const bad = corrupt(code, distinctPositions(errors, code.length, r), r);
      expect(rsDecode(bad, 16)).toEqual(data);
    }
  });

  test("corrects errors and erasures with 2e + E ≤ nsym", () => {
    const r = rng(2);
    for (let trial = 0; trial < 400; trial++) {
      const data = randomBytes(20, r);
      const code = rsEncode(data, 16);
      const erasures = Math.floor(r() * 17);
      const errors = Math.floor(r() * (Math.floor((16 - erasures) / 2) + 1));
      const positions = distinctPositions(erasures + errors, code.length, r);
      const bad = corrupt(code, positions, r);
      expect(rsDecode(bad, 16, positions.slice(0, erasures))).toEqual(data);
    }
  });

  test("refuses (rather than lies) for most codewords far beyond its power", () => {
    const r = rng(3);
    let wrong = 0;
    for (let trial = 0; trial < 300; trial++) {
      const data = randomBytes(20, r);
      const code = rsEncode(data, 16);
      const bad = corrupt(code, distinctPositions(14, code.length, r), r);
      const out = rsDecode(bad, 16);
      if (out && !out.every((b, i) => b === data[i])) wrong++;
    }
    // the CRC catches the rest
    expect(wrong).toBeLessThan(10);
  });
});

describe("frame", () => {
  test("round-trips an id through soft bits", () => {
    const r = rng(4);
    for (let trial = 0; trial < 50; trial++) {
      const id = randomBytes(ID_BYTES, r);
      const soft = Float32Array.from(frameBits(encodeFrame(id)));
      expect(soft.length).toBe(CODE_BITS);
      expect(decodeSoft(soft)).toEqual(id);
    }
  });

  test("uses low confidence as erasures to fix more than errors alone could", () => {
    const r = rng(5);
    const id = randomBytes(ID_BYTES, r);
    const soft = Float32Array.from(frameBits(encodeFrame(id)));
    // 7 bad bytes is more than the 5 plain decoding fixes, but these are marked as erasures
    for (const byte of distinctPositions(7, CODE_BYTES, r)) {
      const bit = byte * 8 + Math.floor(r() * 8);
      soft[bit] = -(soft[bit] as number) * 0.05;
    }
    expect(decodeSoft(soft)).toEqual(id);
  });

  test("never returns a wrong id for garbage", () => {
    const r = rng(6);
    for (let trial = 0; trial < 2000; trial++) {
      const soft = Float32Array.from({ length: CODE_BITS }, () => r() * 2 - 1);
      expect(decodeSoft(soft)).toBeNull();
    }
  });

  test("base64url carries exactly 8 bytes", () => {
    const id = randomBytes(ID_BYTES, rng(7));
    const text = toBase64Url(id);
    expect(text).toHaveLength(11);
    expect(fromBase64Url(text)).toEqual(id);
    expect(fromBase64Url(`${text}A`)).toBeNull();
    expect(fromBase64Url("not a code")).toBeNull();
  });
});

describe("a text as an id", () => {
  test.each(["", "a", "HELLO", "table 12", "päivä", "日本"])("%p comes back as it went in", (text) => {
    const id = textToId(text);
    expect(id.length).toBe(ID_BYTES);
    expect(idToText(id)).toBe(text);
  });

  test("a text longer than an id is refused", () => {
    expect(() => textToId("nine char")).toThrow(RangeError);
    expect(() => textToId("日本語")).toThrow(RangeError);
  });

  test("an id that is no text gives none", () => {
    expect(idToText(Uint8Array.of(0xff, 0xfe, 1, 2, 3, 4, 5, 6))).toBeNull();
    expect(idToText(Uint8Array.of(65, 0, 66, 0, 0, 0, 0, 0))).toBeNull();
  });
});
