import { type Hand, hand, STEADY } from "@vastamaki/particlepair/testing";

interface CameraSetup {
  width: number;
  height: number;
  radius: number;
  turn: number;
  squeeze: number;
  offset: [number, number];
  room: number;
  noise: number;
  exposure: number;
}

const PHONE: CameraSetup = {
  width: 640,
  height: 480,
  radius: 150,
  turn: 0.12,
  squeeze: 0.95,
  offset: [16, -10],
  room: 0.004,
  noise: 0.004,
  exposure: 1 / 60,
};

const LINEAR = Float32Array.from({ length: 256 }, (_, i) =>
  i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4,
);
const ENCODE = Uint8Array.from({ length: 4097 }, (_, i) => {
  const c = i / 4096;
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
});

const NOISE = (() => {
  const out = new Float32Array(1 << 16);
  let seed = 1;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < out.length; i++)
    out[i] = Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
  return out;
})();

export function createSimCamera(shake: Hand = STEADY, setup: CameraSetup = PHONE) {
  const poseAt = hand(shake, 3);
  const { width, height, radius, room, noise } = setup;
  const frame = document.createElement("canvas");
  frame.width = width;
  frame.height = height;
  const context = frame.getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "high";
  let shot = 0;

  return {
    capture(canvas: HTMLCanvasElement, time = 0): ImageData {
      const ball = Math.min(canvas.width, canvas.height) * 0.4;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = 1;
      context.fillStyle = "#000";
      context.fillRect(0, 0, width, height);
      const LOOKS = 3;
      for (let k = 0; k < LOOKS; k++) {
        const pose = poseAt(time + (setup.exposure * k) / (LOOKS - 1));
        const scale = (radius * pose.scale) / ball;
        const slant = Math.atan2(pose.tiltY, pose.tiltX);
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.globalAlpha = 1 / (k + 1);
        context.translate(
          width / 2 + setup.offset[0] + pose.dx * width,
          height / 2 + setup.offset[1] + pose.dy * width,
        );
        context.rotate(slant);
        context.scale(setup.squeeze * Math.cos(Math.hypot(pose.tiltX, pose.tiltY)), 1);
        context.rotate(-slant);
        context.rotate(setup.turn + pose.roll);
        context.scale(scale, scale);
        context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
      }
      context.globalAlpha = 1;
      const out = context.getImageData(0, 0, width, height);
      const data = out.data;
      let at = Math.imul(++shot, 40503) & 65535;
      for (let o = 0; o < data.length; o += 4) {
        for (let c = 0; c < 3; c++) {
          const light = LINEAR[data[o + c]!]! + room + noise * NOISE[at]!;
          at = (at + 1) & 65535;
          data[o + c] = ENCODE[light <= 0 ? 0 : light >= 1 ? 4096 : Math.round(light * 4096)]!;
        }
        if ((o & 1023) === 0) at = (at + 7919) & 65535;
      }
      return out;
    },
  };
}
