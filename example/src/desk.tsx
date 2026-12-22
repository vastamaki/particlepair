import { useState } from "react";
import { BallControls } from "@/components/ball-controls";
import { Camera, NO_SCAN, type Scan, ScanLine } from "@/components/camera";
import { Action, Card, Page, Part, Split } from "@/components/page";
import { SelfCheck } from "@/components/self-check";
import { type Drawing, NOT_DRAWN, Stage, Trouble } from "@/components/stage";
import { useBall } from "@/lib/use-ball";
import { useSelfCheck } from "@/lib/use-self-check";

export function Desk() {
  const ball = useBall();
  const { check, onFrame, seen, held } = useSelfCheck(ball.id, ball.backend, ball.look);
  const [scan, setScan] = useState<Scan>(NO_SCAN);
  const [camera, setCamera] = useState(false);
  const [drawing, setDrawing] = useState<Drawing>(NOT_DRAWN);

  return (
    <Page>
      <Split ball={<Stage ball={ball} onFrame={onFrame} onDrawing={setDrawing} />}>
        <Card>
          <Part>
            <h1 className="font-semibold text-base text-white tracking-tight">particlepair</h1>
            <p className="-mt-2 text-neutral-500">A 64-bit id hidden in a ball of dust</p>
          </Part>
          <BallControls ball={ball} drawing={drawing.line} />
          {drawing.trouble && (
            <Part>
              <Trouble drawing={drawing} />
            </Part>
          )}
          <Part name="Reads back">
            <SelfCheck check={check} id={ball.id} held={held} seen={seen} />
          </Part>
          <Part name="Scan">
            {camera && (
              <>
                <Camera
                  className="aspect-square w-full overflow-hidden rounded-xl bg-black"
                  scan={scan}
                  onScan={setScan}
                />
                <p className="text-neutral-200" data-testid="camera">
                  <ScanLine scan={scan} />
                </p>
              </>
            )}
            <div className="flex gap-2">
              <Action
                main={!camera}
                onClick={() => {
                  setScan(NO_SCAN);
                  setCamera((open) => !open);
                }}
              >
                {camera ? "Close camera" : "Scan with this camera"}
              </Action>
              {camera && scan.id !== null && <Action onClick={() => setScan(NO_SCAN)}>Scan again</Action>}
            </div>
            {!camera && <p className="text-neutral-500 text-xs">Or open this page on a phone and point it here.</p>}
          </Part>
        </Card>
      </Split>
    </Page>
  );
}
