import { useEffect, useRef, useState } from "react";
import type { Mode, SegmentId } from "../contract/types";
import type { LoopGeometry } from "../domain/geometry";
import { LoopScene, webglAvailable, type SceneUpdate } from "../scene/LoopScene";
import { ModeLabel } from "./ModeLabel";

interface Props {
  geo: LoopGeometry;
  mode: Mode;
  version: number;
  update: SceneUpdate;
  reducedMotion: boolean;
  onSelect: (s: SegmentId) => void;
  onUnavailable: (reason: string) => void;
  caption: string;
}

/** VIS-01: 3D projection of the same snapshot the list shows. */
export function Scene3D({ geo, mode, version, update, reducedMotion, onSelect, onUnavailable, caption }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<LoopScene | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    if (!webglAvailable()) {
      onUnavailable("WebGL is not available in this browser");
      return;
    }
    try {
      scene.current = new LoopScene(host.current, geo, reducedMotion);
      setReady(true);
    } catch (e) {
      onUnavailable(`3D view failed to start: ${(e as Error).message}`);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, [geo, reducedMotion, onUnavailable]);

  useEffect(() => {
    if (scene.current) scene.current.onPick = onSelect;
  }, [onSelect]);

  useEffect(() => {
    scene.current?.update(update, version);
  });

  return (
    <figure className="scene3d" aria-label="3D view of the loop">
      <figcaption>
        <ModeLabel mode={mode} detail={`snapshot v${version}`} /> {caption}
      </figcaption>
      <div className="scene-host" ref={host} data-testid="scene-3d" role="img" aria-label={`3D view, ${caption}. The same information is in the list and the 2D schematic.`} />
      <div className="scene-tools">
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.resetCamera()}>⌂ Reset camera</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.streetView()}>Street level</button>
        <span className="muted small">Drag to orbit, pinch or scroll to zoom, tap a curb to select it.</span>
      </div>
    </figure>
  );
}
