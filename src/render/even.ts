// dust clumps by chance and that's noise as strong as the code, so what was drawn is compared coarsely
// with the light that was meant and each patch lifted or dimmed to match, the fine grain stays

/** Side of the coarse picture */
export const EVEN_SIDE = 128;
/** How far it reaches from the middle, in ball radii, the code ends at 0.63 */
export const EVEN_REACH = 0.8;
/** Blur in coarse pixels, finer than the finest wave but wide enough for a few hundred sparks */
export const EVEN_BLUR = 1.6;
/** Where it fades out, in ball radii, so the ball keeps its ragged edge */
export const EVEN_FROM = 0.63;
export const EVEN_TO = 0.74;
/** Most a patch is lifted or dimmed */
export const EVEN_MOST = 2;
/** Radius steps of the ring means, they keep the ball's own shading */
export const EVEN_RINGS = 64;
