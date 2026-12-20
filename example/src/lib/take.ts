export interface Shot {
  gray: Uint8Array;
  width: number;
  time: number;
}

export const TAKE_FRAMES = 120;

export function shotOf(frame: ImageData, time: number): Shot {
  const { data, width } = frame;
  const gray = new Uint8Array(data.length / 4);
  for (let i = 0, o = 0; i < gray.length; i++, o += 4) gray[i] = (data[o]! + data[o + 1]! + data[o + 2]! + 1) / 3;
  return { gray, width, time };
}

export interface Told {
  progress: number[];
  found: { id: string; time: number } | null;
  exposure?: unknown;
}

export async function sendTake(shots: Shot[], told?: Told): Promise<string> {
  const name = `take-${Date.now()}`;
  const post = async (file: string, body: BodyInit) => {
    const response = await fetch(`/__capture/${name}/${file}`, { method: "POST", body });
    if (!response.ok) throw new Error(`the dev server answered ${response.status}`);
  };
  const first = shots[0];
  await post(
    "meta.json",
    JSON.stringify({
      width: first?.width,
      height: first ? first.gray.length / first.width : 0,
      times: shots.map((shot) => shot.time),
      agent: navigator.userAgent,
      ...told,
    }),
  );
  await post("frames.gray", new Blob(shots.map((shot) => shot.gray as BlobPart)));
  return name;
}
