import { memo, useMemo, useState } from "react";
import type { CurbRule, SegmentId } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";
import { segmentName } from "../domain/labels";
import { currentDeadline, moveDeadlines, reminders, type ParkedCar } from "../domain/parked";
import { clockDay, clockTime, minutes } from "../domain/time";

interface Props {
  parked: ParkedCar | null;
  /** Side to offer first: the recommended one. */
  suggested: SegmentId | null;
  rules: Partial<Record<string, readonly CurbRule[]>>;
  asOf: number;
  startUtc: string;
  onChange: (car: ParkedCar | null) => void;
}

const when = (startUtc: string, asOf: number, t: number) =>
  Math.floor(t / 86400) === Math.floor(asOf / 86400) ? clockTime(startUtc, t) : `${clockDay(startUtc, t).split(",")[0]} ${clockTime(startUtc, t)}`;

/** "Did you just park?" / "Leaving?": the driver's own check-in, kept on this device, with move-your-car reminders from the posted signs. */
function ParkedCardView({ parked, suggested, rules, asOf, startUtc, onChange }: Props) {
  const [pick, setPick] = useState<SegmentId | "">("");
  const [left, setLeft] = useState<string | null>(null);
  const side: SegmentId = pick || suggested || "D-in";
  const deadlines = useMemo(() => (parked ? moveDeadlines(rules[parked.segment] ?? [], startUtc, parked.parkedT) : []), [parked, rules, startUtc]);
  const due = useMemo(() => (parked ? reminders(deadlines, parked.parkedT) : []), [parked, deadlines]);
  const shown = due.filter((r) => r.atT <= asOf);
  const next = due.find((r) => r.atT > asOf);
  const first = currentDeadline(deadlines, asOf);

  return (
    <section className="card parked" aria-labelledby="parked-title" data-testid="parked">
      <h3 id="parked-title">{parked ? "Your car" : "Did you just park?"}</h3>
      {!parked ? (
        <>
          <p className="small muted">Tell the app where you parked and it reminds you before street cleaning, the school zone or a meter limit.</p>
          <div className="row">
            <label className="inline small">
              Side{" "}
              <select value={side} onChange={(e) => setPick(e.target.value as SegmentId)} data-testid="parked-side">
                {SEGMENT_IDS.map((s) => (
                  <option key={s} value={s}>
                    {segmentName(s)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setLeft(null);
                onChange({ segment: side, parkedT: asOf });
              }}
            >
              Yes, I parked here
            </button>
          </div>
          {left ? <p className="small" role="status">{left}</p> : null}
        </>
      ) : (
        <>
          <p className="small">
            {segmentName(parked.segment as SegmentId)} since {when(startUtc, asOf, parked.parkedT)}.
          </p>
          {first ? (
            <p className={`move-by${first.now || first.atT - asOf < 3600 ? " urgent" : ""}`} data-testid="move-by">
              {first.now ? (
                <strong>Move now: {first.why.replace(/^./, (c) => c.toLowerCase())}.</strong>
              ) : first.atT <= asOf ? (
                <strong>Overdue: {first.why.replace(/^./, (c) => c.toLowerCase())} since {when(startUtc, asOf, first.atT)}.</strong>
              ) : (
                <>
                  <strong>
                    {first.kind === "metered" && first.why.startsWith("Meter starts") ? "Pay or move by" : "Move by"} {when(startUtc, asOf, first.atT)}
                  </strong>{" "}
                  · {first.why} · in {minutes(first.atT - asOf)}
                </>
              )}
            </p>
          ) : (
            <p className="small" data-testid="move-by">No posted rule moves this car again in the next week.</p>
          )}
          {first && deadlines.some((d) => d !== first && d.endT > asOf) ? (
            <p className="small muted" data-testid="then">
              Then:{" "}
              {deadlines
                .filter((d) => d !== first && d.endT > asOf)
                .map((d) => `${d.why} (${when(startUtc, asOf, d.atT)})`)
                .join(" · ")}
            </p>
          ) : null}
          <div role="status" aria-live="polite" data-testid="parked-reminders">
            {shown.length ? (
              <ul className="inbox">
                {shown.map((r) => (
                  <li key={`${r.atT}-${r.deadline.kind}`} className="alert-item">
                    <strong>{when(startUtc, asOf, r.atT)}</strong> {r.text} <span className="muted small">in-app mock</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {next ? <p className="muted small">Next reminder {when(startUtc, asOf, next.atT)}.</p> : null}
          </div>
          <div className="row">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setLeft(`Thanks. In a live app this would tell drivers nearby that a space on ${segmentName(parked.segment as SegmentId)} just opened. Here it stays on this device.`);
                onChange(null);
              }}
            >
              I'm leaving now
            </button>
          </div>
        </>
      )}
      <p className="muted small">Saved on this device only. Reminders appear in the app; nothing is sent anywhere.</p>
    </section>
  );
}

export const ParkedCard = memo(ParkedCardView);
