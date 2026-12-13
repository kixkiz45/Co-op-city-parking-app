import type { Clock } from "../state/useClock";
import { SPEEDS, type Speed } from "../state/useClock";
import { clockDay, clockTime, zoneAbbrev } from "../domain/time";

interface Props {
  clock: Clock;
  duration: number;
  startUtc: string;
  snapshotVersion: number;
  onRestart: () => void;
}

export function Playback({ clock, duration, startUtc, snapshotVersion, onRestart }: Props) {
  const t = Math.floor(clock.t);
  return (
    <section className="playback" aria-label="Scenario playback">
      <div className="playback-row">
        <button type="button" className="btn primary" onClick={() => clock.setPlaying(!clock.playing)} aria-pressed={clock.playing}>
          {clock.playing ? "❚❚ Pause" : "▶ Play"}
        </button>
        <button type="button" className="btn" onClick={onRestart}>↺ Restart</button>
        <label className="inline">
          <span>Speed</span>
          <select value={clock.speed} onChange={(e) => clock.setSpeed(Number(e.target.value) as Speed)}>
            {SPEEDS.map((s) => (
              <option key={s} value={s}>{s === 1 ? "Real time" : `${s}×`}</option>
            ))}
          </select>
        </label>
        <output className="clock" aria-live="off" data-testid="scenario-clock" data-t={t}>
          <strong>{clockTime(startUtc, t)}</strong> {zoneAbbrev(startUtc, t)} · {clockDay(startUtc, t)}
          <span className="muted"> · scenario clock, not live</span>
        </output>
      </div>
      <input
        type="range"
        className="scrubber"
        min={0}
        max={duration}
        step={60}
        value={t}
        onChange={(e) => clock.setT(Number(e.target.value))}
        aria-label="Scenario time"
        aria-valuetext={`${clockTime(startUtc, t)} scenario time`}
      />
      <div className="muted small">Snapshot v{snapshotVersion}</div>
    </section>
  );
}
