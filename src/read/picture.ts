export interface Gray {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

// plain average of r, g, b, eye weights would lose most of a blue code
export function grayFromRGBA(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, maxSide = 0): Gray {
  const scale = maxSide > 0 ? Math.max(1, Math.ceil(Math.max(width, height) / maxSide)) : 1;
  const w = Math.floor(width / scale);
  const h = Math.floor(height / scale);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const i = ((y * scale + dy) * width + x * scale + dx) * 4;
          sum += (rgba[i] as number) + (rgba[i + 1] as number) + (rgba[i + 2] as number);
        }
      }
      data[y * w + x] = sum / (3 * scale * scale);
    }
  }
  return { width: w, height: h, data };
}

// bilinear, -1 outside
export function sample(img: Gray, x: number, y: number) {
  const fx = x - 0.5;
  const fy = y - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= img.width || y0 + 1 >= img.height) return -1;
  const ax = fx - x0;
  const ay = fy - y0;
  const i = y0 * img.width + x0;
  const d = img.data;
  return (
    (d[i] as number) * (1 - ax) * (1 - ay) +
    (d[i + 1] as number) * ax * (1 - ay) +
    (d[i + img.width] as number) * (1 - ax) * ay +
    (d[i + img.width + 1] as number) * ax * ay
  );
}

export function shrink(img: Gray, maxSide: number): { small: Gray; scale: number } {
  const scale = Math.max(1, Math.ceil(Math.max(img.width, img.height) / maxSide));
  if (scale === 1) return { small: img, scale };
  const w = Math.floor(img.width / scale);
  const h = Math.floor(img.height / scale);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) sum += img.data[(y * scale + dy) * img.width + x * scale + dx] as number;
      data[y * w + x] = sum / (scale * scale);
    }
  return { small: { width: w, height: h, data }, scale };
}
