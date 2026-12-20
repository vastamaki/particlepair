// linear light, brightest channel 1
export type Rgb = readonly [number, number, number];

const toLight = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

// hue only, at full brightness, null if not a colour or black
export function hueOf(css: string): Rgb | null {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return null;
  // canvas keeps the old fillStyle on bad input, so try from two
  context.fillStyle = "#000";
  context.fillStyle = css;
  const first = context.fillStyle;
  context.fillStyle = "#fff";
  context.fillStyle = css;
  if (context.fillStyle !== first) return null;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  const light = [toLight(r! / 255), toLight(g! / 255), toLight(b! / 255)] as const;
  const most = Math.max(...light);
  return most > 0 ? [light[0] / most, light[1] / most, light[2] / most] : null;
}
