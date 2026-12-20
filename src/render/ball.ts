// brightness by distance from the middle (0..1), same recipe as the spark placement
export const ballLight: (r: number) => number = (() => {
  const B = 96;
  const bins = new Float64Array(B);
  for (let i = 0; i < 160; i++)
    for (let j = 0; j < 50; j++) {
      const rho = Math.cbrt((i + 0.5) / 160) * (0.4 + 0.58 * ((j + 0.5) / 50));
      for (let k = 0; k < 160; k++) {
        const ct = ((k + 0.5) / 160) * 2 - 1;
        const near = 0.62 + 0.38 * rho * ct;
        const at = Math.min(B - 1, Math.floor(rho * Math.sqrt(1 - ct * ct) * B));
        bins[at] = bins[at]! + near * (0.75 + 0.5 * near) ** 2;
      }
    }
  let light = Array.from(bins, (v, i) => v / (i + 0.5));
  for (let i = 0; i < 5; i++) light[i] = (light[5]! + light[6]! + light[7]!) / 3;
  for (let pass = 0; pass < 2; pass++)
    light = light.map((v, i) => 0.25 * light[Math.max(0, i - 1)]! + 0.5 * v + 0.25 * light[Math.min(B - 1, i + 1)]!);
  const top = Math.max(...light);
  const table = Float32Array.from(light, (v) => v / top);
  const at = (r: number) => {
    if (r >= 1) return 0;
    const x = r * B - 0.5;
    const i = Math.max(0, Math.min(B - 2, Math.floor(x)));
    const f = Math.max(0, Math.min(1, x - i));
    return table[i]! * (1 - f) + table[i + 1]! * f;
  };
  return Object.assign(at, { table });
})();

export const BALL_LIGHT_TABLE: Float32Array = (ballLight as unknown as { table: Float32Array }).table;
