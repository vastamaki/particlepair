import { CODE_BITS, encodeFrame, frameBits, ID_BYTES } from "../code/frame";

// soft decoding of the id, ordered statistics decoding (Fossorier and Lin 1995)

const ID_BITS = ID_BYTES * 8;
const WORDS = Math.ceil(CODE_BITS / 32);
// how many of the least sure pivots get doubted in pairs
const DOUBTED = 28;

// frame(id) = ZERO xor the rows of the id's set bits, encoding is linear up to a constant
const ZERO = frameBits(encodeFrame(new Uint8Array(ID_BYTES)));
const pack = (bits: ArrayLike<number>, constant: ArrayLike<number> | null) => {
  const out = new Uint32Array(WORDS);
  for (let i = 0; i < CODE_BITS; i++)
    if ((bits[i] as number) > 0 !== (constant !== null && (constant[i] as number) > 0))
      out[i >> 5] = (out[i >> 5] as number) | (1 << (i & 31));
  return out;
};
const ROWS = Array.from({ length: ID_BITS }, (_, bit) => {
  const id = new Uint8Array(ID_BYTES);
  id[bit >> 3] = 0x80 >> (bit & 7);
  return pack(frameBits(encodeFrame(id)), ZERO);
});

export interface Nearest {
  id: Uint8Array;
  // bits of the reading the id's word contradicts
  wrong: number;
}

// positive means 1, size is how sure
export function nearestId(soft: ArrayLike<number>): Nearest {
  const want = new Uint8Array(CODE_BITS);
  const sure = new Float64Array(CODE_BITS);
  const order = new Uint16Array(CODE_BITS);
  for (let i = 0; i < CODE_BITS; i++) {
    want[i] = (soft[i] as number) > 0 !== (ZERO[i] as number) > 0 ? 1 : 0;
    sure[i] = Math.abs(soft[i] as number);
    order[i] = i;
  }
  order.sort((a, b) => (sure[b] as number) - (sure[a] as number));

  // surest independent bits become pivots
  const rows: Uint32Array[] = ROWS.map((row) => Uint32Array.from(row));
  const pivots: number[] = [];
  for (let o = 0; o < CODE_BITS && pivots.length < ID_BITS; o++) {
    const at = order[o] as number;
    const word = at >> 5;
    const mask = 1 << (at & 31);
    let found = -1;
    for (let r = pivots.length; r < ID_BITS; r++)
      if ((rows[r] as Uint32Array)[word]! & mask) {
        found = r;
        break;
      }
    if (found < 0) continue;
    const row = rows[found] as Uint32Array;
    rows[found] = rows[pivots.length] as Uint32Array;
    rows[pivots.length] = row;
    for (let r = 0; r < ID_BITS; r++) {
      const other = rows[r] as Uint32Array;
      if (other === row || !(other[word]! & mask)) continue;
      for (let w = 0; w < WORDS; w++) other[w] = (other[w] as number) ^ (row[w] as number);
    }
    pivots.push(at);
  }

  const word = new Uint32Array(WORDS);
  for (let r = 0; r < pivots.length; r++) {
    if (!want[pivots[r] as number]) continue;
    const row = rows[r] as Uint32Array;
    for (let w = 0; w < WORDS; w++) word[w] = (word[w] as number) ^ (row[w] as number);
  }
  // cost of flipping bit i
  const gain = new Float64Array(CODE_BITS);
  for (let i = 0; i < CODE_BITS; i++) {
    const is = ((word[i >> 5] as number) >>> (i & 31)) & 1;
    gain[i] = is === want[i] ? (sure[i] as number) : -(sure[i] as number);
  }
  const members = rows.map((row) => {
    const list: number[] = [];
    for (let i = 0; i < CODE_BITS; i++) if (((row[i >> 5] as number) >>> (i & 31)) & 1) list.push(i);
    return list;
  });
  const alone = members.map((list) => {
    let sum = 0;
    for (const i of list) sum += gain[i] as number;
    return sum;
  });
  // flip none, one or two pivots, cheapest wins
  let best = 0;
  let bestA = -1;
  let bestB = -1;
  for (let a = 0; a < pivots.length; a++) {
    if ((alone[a] as number) < best) {
      best = alone[a] as number;
      bestA = a;
      bestB = -1;
    }
    // pairs only among the least sure
    if (a < pivots.length - DOUBTED) continue;
    const list = members[a] as number[];
    for (let b = a + 1; b < pivots.length; b++) {
      // shared bits flip twice, so they cancel
      const row = rows[b] as Uint32Array;
      let both = 0;
      for (const i of list) if (((row[i >> 5] as number) >>> (i & 31)) & 1) both += gain[i] as number;
      const added = (alone[a] as number) + (alone[b] as number) - 2 * both;
      if (added < best) {
        best = added;
        bestA = a;
        bestB = b;
      }
    }
  }
  for (const r of [bestA, bestB]) {
    if (r < 0) continue;
    const row = rows[r] as Uint32Array;
    for (let w = 0; w < WORDS; w++) word[w] = (word[w] as number) ^ (row[w] as number);
  }

  const id = new Uint8Array(ID_BYTES);
  let wrong = 0;
  for (let i = 0; i < CODE_BITS; i++) {
    const is = ((word[i >> 5] as number) >>> (i & 31)) & 1;
    if (is !== want[i]) wrong++;
    if (i < ID_BITS && is !== ((ZERO[i] as number) > 0 ? 1 : 0))
      id[i >> 3] = (id[i >> 3] as number) | (0x80 >> (i & 7));
  }
  return { id, wrong };
}
