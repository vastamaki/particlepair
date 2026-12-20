import { PARAM_VECS } from "../../params";

export default /* wgsl */ `
const TAU = 6.283185307;
struct U { p: array<vec4f, ${PARAM_VECS}> }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
`;
