import { useState } from "react";
import { BallControls } from "@/components/ball-controls";
import { Camera, NO_SCAN, type Scan, ScanLine } from "@/components/camera";
import { Action, Card, Page, Part, Progress } from "@/components/page";
import { Stage } from "@/components/stage";
import { useBall } from "@/lib/use-ball";
import { useRecorder } from "@/lib/use-recorder";

export function Phone() {
  const ball = useBall();
  const [scanning, setScanning] = useState(true);
  const [options, setOptions] = useState(false);
  const [scan, setScan] = useState<Scan>(NO_SCAN);
  const recorder = useRecorder(scan);

  const live = scan.camera === "live";
  const flip = () => {
    setScan(NO_SCAN);
    setScanning((on) => !on);
  };

  if (!scanning)
    return (
      <Page>
        <Stage ball={ball} />
        <Card
          foot
          over={
            <p className="text-center font-mono text-neutral-100 text-xl tracking-tight" data-testid="id">
              {ball.text || ball.id}
            </p>
          }
        >
          {options && <BallControls ball={ball} bare />}
          <Part>
            <div className="flex gap-2">
              <Action onClick={() => setOptions((open) => !open)}>{options ? "Hide options" : "Options"}</Action>
              <Action main onClick={flip}>
                Scanner
              </Action>
            </div>
          </Part>
        </Card>
      </Page>
    );

  return (
    <Page>
      <Camera className="absolute inset-0" scan={scan} onScan={setScan} onFrame={recorder?.onFrame} />
      <Card foot>
        <Part>
          <div className="flex flex-col gap-2.5" aria-live="polite" data-testid="camera">
            <p className="text-base text-neutral-100">
              <ScanLine scan={scan} />
            </p>
            <Progress value={scan.id !== null ? 1 : scan.progress} />
            {live && (
              <p className="text-neutral-500 text-xs" data-testid="seen">
                {recorder?.status ?? (scan.id !== null ? "Done" : scan.seeing ? "Ball in view" : "Searching")}
                {scan.exposure &&
                  (scan.exposure.set === null
                    ? " · this camera's exposure cannot be set"
                    : ` · exposure ${scan.exposure.set} of ${scan.exposure.range?.min} to ${scan.exposure.range?.max}`)}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            {!live ? null : scan.id !== null ? (
              <Action main onClick={() => setScan((was) => ({ ...was, id: null }))}>
                Scan again
              </Action>
            ) : recorder ? (
              <Action onClick={recorder.start}>Record</Action>
            ) : null}
            <Action onClick={flip}>Show the ball</Action>
          </div>
        </Part>
      </Card>
    </Page>
  );
}
