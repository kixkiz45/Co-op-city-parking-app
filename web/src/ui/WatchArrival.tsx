import { memo } from "react";
import type { ExampleCar } from "../domain/arrival";
import type { VehicleView } from "../domain/replay";
import { buildingName, segmentName } from "../domain/labels";
import { clockTime, minutes } from "../domain/time";
import { ModeLabel } from "./ModeLabel";

interface Props {
  car: ExampleCar | null;
  live: VehicleView | undefined;
  t: number;
  startUtc: string;
  building: string;
  onWatch: () => void;
  onStop: () => void;
  watching: boolean;
}

/** VIS-04: follow one simulated car near your ETA. It can fail; the demo is not rigged to win. */
function WatchArrivalView({ car, live, t, startUtc, building, onWatch, onStop, watching }: Props) {
  const done = car && car.outcome.kind !== "unfinished" && t >= car.outcome.t;
  return (
    <section className="card watch" aria-labelledby="watch-title" data-testid="watch-arrival">
      <h3 id="watch-title">Watch my arrival</h3>
      <ModeLabel mode="simulation" detail="example car, synthetic id" />
      {!car ? (
        <p>No simulated car arrives after this time in this scenario.</p>
      ) : (
        <>
          <p>
            Follows <strong>{car.vehicleId}</strong>, a simulated driver entering at {clockTime(startUtc, car.enterT)} via {car.entry === "E1" ? "the north-west" : "the south-east"} entry
            {car.matchedBuilding ? ` heading to ${buildingName(car.building as never)}` : ` (no simulated car to ${building} then; this one goes to ${buildingName(car.building as never)})`}.
            It follows the same rules as every other car and is not you.
          </p>
          <div className="row">
            {watching ? (
              <button type="button" className="btn" onClick={onStop}>Stop following</button>
            ) : (
              <button type="button" className="btn primary" onClick={onWatch}>▶ Watch my arrival</button>
            )}
          </div>
          {watching ? (
            <p role="status" aria-live="polite" data-testid="watch-status">
              {t < car.enterT
                ? `Arrives at ${clockTime(startUtc, car.enterT)}.`
                : done
                  ? car.outcome.kind === "parked"
                    ? `Parked on ${segmentName(car.outcome.segment)} after ${minutes(car.outcome.searchS)} of searching${car.outcome.reroutes ? `, ${car.outcome.reroutes} reroute${car.outcome.reroutes > 1 ? "s" : ""}` : ""}. Exact wait shown because this is a simulation.`
                    : car.outcome.kind === "gave_up"
                      ? `Gave up after ${minutes(car.outcome.searchS)} and ${car.outcome.reroutes} reroutes: the loop had no acceptable space.`
                      : ""
                  : live?.state === "seeking"
                    ? `Looking for a space on Road ${live.road ?? "?"}${live.reroutes ? ` (rerouted ${live.reroutes}×)` : ""}…`
                    : "On the way…"}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

/** Memoized: re-renders only when its inputs change, not on every animation frame. */
export const WatchArrival = memo(WatchArrivalView);
