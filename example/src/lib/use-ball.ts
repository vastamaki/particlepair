import {
  type BackendChoice,
  ID_BYTES,
  LOOK_NAMES,
  type LookName,
  textToId,
  toBase64Url,
} from "@vastamaki/particlepair";
import { useState } from "react";

const FIRST_ID = "AQIDBAUGBwg";
// in a dark room white clips all three channels at once and the code is gone, this clips one at a time
const FIRST_COLOR = "#58a6ff";
const BACKENDS: readonly BackendChoice[] = ["auto", "webgpu", "webgl"];

const query = new URLSearchParams(location.search);
function fitting(text: string) {
  const encoder = new TextEncoder();
  let kept = "";
  for (const letter of text) {
    if (letter === "\0" || encoder.encode(kept + letter).length > ID_BYTES) break;
    kept += letter;
  }
  return kept;
}

export function askedSpin(): number | undefined {
  const value = Number(query.get("spin") ?? Number.NaN);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function askedExposure(): number | undefined {
  const asked = query.get("exposure");
  const value = asked === null ? Number.NaN : Number(asked);
  return Number.isFinite(value) ? value : undefined;
}

export function useBall() {
  const [id, setId] = useState(() => query.get("id") ?? FIRST_ID);
  const [text, setText] = useState("");
  const [color, setColor] = useState(() => query.get("color") ?? FIRST_COLOR);
  const [backend, setBackend] = useState<BackendChoice>(
    () => BACKENDS.find((choice) => choice === query.get("backend")) ?? "auto",
  );
  const [look, setLook] = useState<LookName>(() => LOOK_NAMES.find((name) => name === query.get("look")) ?? "glow");
  const [strength] = useState(() => {
    const asked = query.get("strength");
    const value = asked === null ? Number.NaN : Number(asked);
    return Number.isFinite(value) && value >= 0 ? value : 1;
  });
  return {
    spin: askedSpin(),
    look,
    setLook,
    strength,
    id: text ? toBase64Url(textToId(text)) : id,
    text,
    setText: (next: string) => setText(fitting(next)),
    renew: () => {
      setText("");
      setId(toBase64Url(crypto.getRandomValues(new Uint8Array(ID_BYTES))));
    },
    color,
    setColor,
    backend,
    setBackend,
  };
}

export type Ball = ReturnType<typeof useBall>;
