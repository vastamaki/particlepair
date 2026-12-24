# particlepair

<p align="center"><img src=".github/particlepair.gif" width="240" height="240" alt="A ball of glowing white dust, shimmering"></p>

A ball of glowing dust that carries a 64-bit id, and the reader that gets the id back out through a phone's camera.

**Demo: [particlepair.vastamaki.dev](https://particlepair.vastamaki.dev)**. Open it on a desktop, then again on a phone, and point the phone at the ball.

The code is not visible. A phone pointed at the ball for about a second reads it. It is made for handing a short id from one screen to a phone: signing in, pairing, opening the right page.

## Install

```bash
bun add github:vastamaki/particlepair
```

The package ships as TypeScript source with no build step; your bundler compiles it. React is optional.

## Use

The screen that shows the ball:

```tsx
import { ParticlePair } from "@vastamaki/particlepair/react";

<ParticlePair id={sessionId} className="size-80" />;
```

`id` is 8 bytes (`Uint8Array`) or the same as 11 characters of base64url. To carry a short text instead (at most 8 bytes of UTF-8), give `text` and turn what the phone read back with `idToText`.

The phone that reads it:

```tsx
import { ParticlePairScanner } from "@vastamaki/particlepair/react";

<ParticlePairScanner className="aspect-square w-full" onFound={(id, code) => claim(code)} />;
```

It opens the back camera, reads in a worker and calls `onFound` once with the 8 bytes and their base64url. It needs https or localhost, as any camera does.

Without React:

```ts
import { createScanner, mountParticlePair, ParticlePairReader } from "@vastamaki/particlepair";

const pair = mountParticlePair(element, { id }); // the ball
const scanner = createScanner({ onFound }); // push(ImageData, seconds) frames into it
const reader = new ParticlePairReader(); // or read frames yourself, on any thread
```

In an Expo app on iOS, the same two components, drawn with Metal and read in Swift:

```tsx
import { isAvailable, ParticlePair, ParticlePairScanner } from "@vastamaki/particlepair/native";

<ParticlePair id={sessionId} style={{ flex: 1 }} />;
<ParticlePairScanner style={{ flex: 1 }} onFound={(id, code) => claim(code)} />;
```

It needs iOS 17, a development build (not Expo Go) and `NSCameraUsageDescription` in the app's `Info.plist`. There is no Android version: there `isAvailable` is `false`, the ball draws nothing and calls `onError`, and the scanner's `onCamera` says `unavailable`.

### `<ParticlePair>` props

| Prop          | Default    |                                                                                                               |
| ------------- | ---------- | ------------------------------------------------------------------------------------------------------------- |
| `id` / `text` | none       | What to carry. Changing it melts the old code into the new one. With neither, the ball has no code.           |
| `look`        | `"nebula"` | `"nebula"`, `"dust"` or `"glow"`.                                                                             |
| `color`       | a blue     | Any CSS colour; only its hue is used, and white gives white. Nebula has its own three colours and ignores it. |
| `strength`    | `1`        | How strongly the code is drawn. More reads sooner and shows more.                                             |
| `spin`        | `0.25`     | How fast the code turns, in radians a second. The scanner must be given the same.                             |
| `backend`     | `"auto"`   | WebGPU where it works, WebGL2 otherwise. Or force `"webgpu"` or `"webgl"`.                                    |
| `quality`     | `"auto"`   | Share of sparks drawn, 0.25 to 1. `"auto"` draws fewer when frames run long.                                  |
| `fps`         | `60`       | The most frames drawn a second, whatever the screen's own rate.                                               |
| `paused`      | `false`    | Stops drawing.                                                                                                |

There are also `maxPixels` and the callbacks `onBackend`, `onQuality`, `onFallback`, `onError`, `onFrame` and `handle`.

### `<ParticlePairScanner>` props

| Prop                     |                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `onFound`                | Once, with the id as bytes and as base64url.                                                                  |
| `onStatus`               | After every frame: `searching`, `reading` with a `progress` from 0 to 1, or `found`.                          |
| `onCamera`               | `starting`, `live`, `denied` or `unavailable`.                                                                |
| `paused`                 | Stops reading; the camera stays on. Unpausing starts a new scan.                                              |
| `spin`                   | The turning rate, where the ball was given another than the default.                                          |
| `exposure`, `onExposure` | Asks the camera for more or less exposure, in stops, and tells what it answered. Only some browsers allow it. |
| `children`               | Drawn over the camera's picture: a ring to aim with, a hint.                                                  |

### On iOS

`backend`, `onBackend`, `onFallback`, `onFrame` and `className` are for the web only: on iOS there is one way of drawing, no canvas to hand over and no CSS. The rest works the same on both.

The native ball's `style` is React Native's, and its `color` is any colour React Native reads. Its `handle` has no `canvas`, `backend` or `destroy`. More than 60 `fps` needs `CADisableMinimumFrameDurationOnPhone` in the `Info.plist`. It also takes:

| Prop      |                                                                |
| --------- | -------------------------------------------------------------- |
| `colors`  | Up to three colours in place of the nebula's own.              |
| `calm`    | Slower and stiller. Give it the phone's reduce motion setting. |
| `onReady` | Once the ball can be drawn, a good time to fade it in.         |

The native scanner's `onStatus` comes at most ten times a second, and while it reads it also gives the ball's `size` as a share of the picture, for a hint to come closer or move back. `exposure` can be any part of a stop, so the `step` that `onExposure` tells is 0.

Hold the phone 20 to 30 cm away: an iPhone's main camera can't focus much closer than that.

## Looks

| Look     | Sparks                |                                                                    |
| -------- | --------------------- | ------------------------------------------------------------------ |
| `nebula` | 200 000, half alight  | Dust in teal, magenta and blue that drifts and fades. The default. |
| `dust`   | 200 000, half alight  | The same dust in one hue of your choice.                           |
| `glow`   | 1 400 000, all alight | A smooth glowing ball in one hue.                                  |

All three carry the same code in the same way.

## How it works

1. **The id becomes 160 bits.** 8 bytes of id, a CRC-16 and 10 Reed–Solomon parity bytes. The extra bits let a noisy reading still give the right id, and keep noise from reading as one.
2. **Each bit is one wave.** There are no cells. Every bit is the sign of one smooth spiral wave of light over the disc, and one more wave of fixed sign, the pilot, tells which way up the code is. Added together the waves look like cloud.
3. **The code is weak, and it turns.** The ball is drawn as drifting sparks. The code only changes a spark's brightness by 3 to 9 percent, which is less than the difference between one spark and the next, so an eye does not find it. The code also turns slowly about the middle at a known rate.
4. **The ball takes its own noise out.** Dust clumps by chance, and to a reader those clumps are noise as strong as the code. The drawing knows the light it meant to show, so every frame it compares that with a coarse copy of what it drew and evens the difference out. The grain stays and the clumps go, which is why the code can be this weak (`src/render/even.ts`).
5. **The reader adds frames up.** It finds the ball in each camera frame, takes off the light of the room and of the screen's own black, lays the ball flat, turns it back by the clock and adds it to a running sum. The code stays put in the sum and grows; the grain is different in every frame and averages away. It also works out from the sum how large the ball really is and how far the screen is turned away from the camera, and frames that are white or smeared count for less.
6. **The nearest id wins.** The reader measures the 160 waves in the sum, weighs each bit by how sure it is, and looks for the valid codeword closest to the reading. All waves are drawn equally strong, so one that stands far above the rest is a slope in the light and hardly counts. It accepts an id only when the reading and the codeword correlate by 0.775 or more; in recordings from a phone, grain alone never got over 0.735.

The details are in the source: `src/code/` (framing and waves), `src/render/` (drawing, in WebGPU and WebGL2), `src/read/` (the reader), `src/react/` (the two components), `src/testing/` (a model phone camera for the tests), and `src/native/` with `ios/` (the components for Expo and the Swift behind them).

## Run the example

```bash
bun install
bun dev
```

It opens on https://localhost:5273, and on the same port at this machine's network address for a phone. The certificate is self-signed, so the browser warns once.

A desktop shows the ball, in Glow and light blue to begin with, and one card of controls; it checks itself by reading the ball back through a simulated phone camera. A phone opens the scanner. The address takes `?id=`, `?look=`, `?color=`, `?backend=`, `?strength=`, `?spin=`, `?exposure=` and `?hand=`, and `?phone` shows the phone's page on a desktop.

Under `bun dev` the phone's page has a **Record** button that sends one scan's camera frames to the dev server (`example/captures/`). A production build has neither the button nor the endpoint. `example/Dockerfile` builds the example into an nginx image.

## Check

```bash
bun run test
bun run typecheck
bun run check
```

On a Mac with Xcode the tests also build the iOS reader and check that it answers the same as the one in TypeScript, on the same frame, and that the ball is drawn from the same numbers. Change the two together.

## Limits

- **Measured on one phone.** An iPhone in Safari read the ball off a desktop monitor in about a second and a half. Its recordings of an LCD seen from the side, played back to the reader, take about a second on average and up to four. Other phones, screens and lighting have not been measured.
- **The iOS version was tried on one iPhone**, which read the ball off another screen. How many sparks an older one can draw in time has not been measured.
- **The whole ball must be in the camera's picture, on a ground darker than the ball.**
- **Ball and scanner must agree on `spin`.**
- **A slower turn or a weaker code takes longer to read.**
- **One exactly drawn frame holds the code.** Hidden means hidden from the eye. A program can read a single screenshot.
- **White is the easiest to overexpose.** In a dark room it can come out blank in the camera. In simulation a mixed hue like the default blue takes at least four times the overexposure; a pure blue does no better than white.
- **A window mirrored on the ball can still stop a read.** An evenly lit room does not, in simulation.
- **It carries 8 bytes**: an id or a very short text, not a link.
- **The id is not a secret.** Anyone who can see the ball can read it. The server must decide what an id is worth.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). Free for personal, research and other noncommercial use. Commercial use is not allowed without a separate licence from the author.
