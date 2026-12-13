import { useEffect, useMemo, useState } from "react";
import type { Mode, ScenarioFixture, SegmentId } from "../contract/types";
import { loadScenario, loadStatic, type StaticData } from "../data/fixtures";
import { LoopGeometry } from "../domain/geometry";
import { MODE_LABEL } from "../domain/labels";
import { ingest } from "../domain/observations";
import { planArrival } from "../domain/plan";
import { Replay } from "../domain/replay";
import { useClock } from "../state/useClock";
import { PlanForm, type PlanSettings } from "./PlanForm";
import { Comparisons, PlanResult } from "./PlanResult";
import { Playback } from "./Playback";
import { Schematic2D } from "./Schematic2D";
import { SideList } from "./SideList";

export function App() {
  const [data, setData] = useState<StaticData | null>(null);
  const [scenarioFile, setScenarioFile] = useState<string | null>(null);
  const [fixture, setFixture] = useState<ScenarioFixture | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadStatic()
      .then((d) => {
        setData(d);
        const preferred = new URLSearchParams(location.search).get("scenario");
        const pick = d.index.scenarios.find((s) => s.scenario_id === preferred) ?? d.index.scenarios.find((s) => s.sim_ref === "SIM-05") ?? d.index.scenarios[0]!;
        setScenarioFile(pick.file);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!scenarioFile) return;
    setFixture(null);
    loadScenario(scenarioFile).then(setFixture).catch((e: Error) => setError(e.message));
  }, [scenarioFile]);

  return (
    <div className="shell">
      <header className="topbar">
        <h1>Co-op City Parking</h1>
        <span className="synthetic-badge" role="note">Synthetic demo · not real parking data</span>
        {data ? (
          <label className="inline scenario-pick">
            <span>Scenario</span>
            <select value={scenarioFile ?? ""} onChange={(e) => setScenarioFile(e.target.value)}>
              {data.index.scenarios.map((s) => (
                <option key={s.file} value={s.file}>{s.sim_ref} · {s.name}</option>
              ))}
            </select>
          </label>
        ) : null}
      </header>
      {error ? <p role="alert" className="card error">{error}</p> : null}
      {data && fixture ? <Demo key={fixture.scenario.scenario_id} data={data} fixture={fixture} /> : !error ? <p className="card">Loading synthetic scenario…</p> : null}
      <footer className="muted small">
        Phase D demonstration. Roads A–D and Buildings 1–4 are a schematic, not a survey or an address. No accounts, location, cameras or outbound
        messages. Every recommendation is a suggestion, never a reservation.
      </footer>
    </div>
  );
}

function Demo({ data, fixture }: { data: StaticData; fixture: ScenarioFixture }) {
  const geo = useMemo(() => new LoopGeometry(data.geometry), [data.geometry]);
  const replay = useMemo(() => new Replay(fixture), [fixture]);
  const duration = fixture.clock.duration_s;
  const clock = useClock(duration, fixture.demo.now_t);
  const [mode, setMode] = useState<Mode>("arrival_forecast");
  const [selected, setSelected] = useState<SegmentId | null>(null);
  const [settings, setSettings] = useState<PlanSettings>({
    building: fixture.demo.building_id,
    etaMin: fixture.demo.eta_min,
    walkToleranceM: fixture.demo.walk_tolerance_m,
    entry: "E1",
  });

  const second = Math.floor(clock.t);
  const minute = Math.floor(second / 60) * 60;
  const snapshot = replay.at(second);
  const ing = useMemo(() => ingest(fixture.observations, fixture.capacities, minute), [fixture, minute]);
  const plan = useMemo(
    () =>
      planArrival(
        { fixture, geometry: data.geometry, baseline: data.baseline },
        { asOf: minute, targetT: Math.min(duration - 60, minute + settings.etaMin * 60), building: settings.building, walkToleranceM: settings.walkToleranceM, entry: settings.entry },
        ing,
      ),
    [fixture, data, minute, settings, ing, duration],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) || el.isContentEditable) return;
      if (e.key === " " && el.tagName !== "BUTTON" && el.getAttribute("role") !== "button") {
        e.preventDefault();
        clock.setPlaying(!clock.playing);
      } else if (e.key === "]") clock.setT(clock.t + 300);
      else if (e.key === "[") clock.setT(clock.t - 300);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clock]);

  const start = fixture.clock.start_utc;
  return (
    <main className="layout">
      <section className="scenario-intro card">
        <p>
          <strong>{fixture.scenario.sim_ref}: {fixture.scenario.name}.</strong> {fixture.scenario.description}
        </p>
        <p className="muted small">Seed {fixture.scenario.seed} · {fixture.scenario.engine_version} · digest {fixture.event_digest.slice(7, 19)}…</p>
      </section>
      <div className="col-map">
        <div className="mode-tabs" role="tablist" aria-label="Evidence mode">
          {(Object.keys(MODE_LABEL) as Mode[]).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={`tab mode-${m}`} onClick={() => setMode(m)}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <Schematic2D geo={geo} mode={mode} plan={plan} snapshot={snapshot} selected={selected} onSelect={setSelected} />
        <Playback clock={clock} duration={duration} startUtc={start} snapshotVersion={snapshot.version} onRestart={() => clock.setT(0)} />
        <p className="muted small">Keys: Space play/pause · [ and ] move 5 minutes.</p>
      </div>
      <div className="col-plan">
        <PlanForm value={settings} onChange={setSettings} asOf={minute} startUtc={start} duration={duration} />
        <PlanResult plan={plan} startUtc={start} />
        <Comparisons plan={plan} startUtc={start} />
      </div>
      <div className="col-wide">
        <SideList plan={plan} snapshot={snapshot} startUtc={start} selected={selected} onSelect={setSelected} />
      </div>
    </main>
  );
}
