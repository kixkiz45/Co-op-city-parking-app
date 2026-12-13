import { memo, useState } from "react";
import { originFromGps, type Origin } from "../domain/origin";

interface Props {
  origin: Origin | null;
  landmarks: readonly Origin[];
  anchor: { lat: number; lon: number };
  picking: boolean;
  onPicking: (on: boolean) => void;
  onChange: (o: Origin | null) => void;
  /** Driving time to the recommended side, when one is known. */
  bestDriveS?: number | null;
}

const fmtDrive = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s / 5) * 5)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

/** Three quick ways to say where you are. GPS is opt-in and never leaves the phone. */
function WhereAreYouView({ origin, landmarks, anchor, picking, onPicking, onChange, bestDriveS }: Props) {
  const [gpsNote, setGpsNote] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const useGps = () => {
    setGpsNote(null);
    if (!("geolocation" in navigator)) {
      setGpsNote("This browser cannot share a location. Tap the map or pick a place.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const r = originFromGps(anchor, pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        if (r.ok) {
          onPicking(false);
          onChange(r.origin);
        } else setGpsNote(r.reason);
      },
      (err) => {
        setLocating(false);
        setGpsNote(err.code === err.PERMISSION_DENIED ? "Location permission was declined. Tap the map or pick a place." : "Could not get a location fix. Tap the map or pick a place.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  return (
    <section className="card where" aria-label="Where are you?" data-testid="where">
      <h2>Where are you?</h2>
      <div className="where-actions">
        <button type="button" className="btn primary" onClick={useGps} disabled={locating}>
          {locating ? "Locating…" : "Use my location"}
        </button>
        <button type="button" className={`btn ${picking ? "on" : ""}`} aria-pressed={picking} onClick={() => onPicking(!picking)}>
          {picking ? "Tap the map…" : "Tap the map"}
        </button>
        <label className="inline where-pick">
          <span className="sr-only">Pick a place</span>
          <select
            aria-label="Pick a place"
            value={origin?.source === "landmark" ? origin.label : ""}
            onChange={(e) => {
              const l = landmarks.find((x) => x.label === e.target.value);
              onPicking(false);
              onChange(l ?? null);
            }}
          >
            <option value="">Pick a place…</option>
            {landmarks.map((l) => (
              <option key={l.label} value={l.label}>{l.label}</option>
            ))}
          </select>
        </label>
      </div>
      {origin ? (
        <p className="where-now" data-testid="origin-label">
          From <strong>{origin.label}</strong>
          {bestDriveS != null ? <> · about {fmtDrive(bestDriveS)} to the best side</> : null}{" "}
          <button type="button" className="link" onClick={() => onChange(null)}>Clear</button>
        </p>
      ) : (
        <p className="muted small">Say where you are and the answer ranks curbs by how soon you can reach them, before someone else does.</p>
      )}
      {gpsNote ? <p className="notice small" role="status">{gpsNote}</p> : null}
      <p className="muted small">Location is optional. A GPS fix stays in this browser: it is not stored or sent anywhere.</p>
    </section>
  );
}

export const WhereAreYou = memo(WhereAreYouView);
