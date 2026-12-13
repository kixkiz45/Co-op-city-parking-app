import { useCallback, useEffect, useRef, useState } from "react";

export const SPEEDS = [1, 5, 10, 60, 300] as const;
export type Speed = (typeof SPEEDS)[number];

/**
 * Scenario display clock. Advances with requestAnimationFrame while playing; it is never wall-clock
 * time and never changes occupancy (views read snapshots at this time).
 */
export function useClock(duration: number, initial: number, autoPlay = false) {
  const [t, setTState] = useState(initial);
  const [playing, setPlaying] = useState(autoPlay);
  // A living view plays in real time so cars drive at street speed; manual playback defaults to a 60x time-lapse.
  const [speed, setSpeed] = useState<Speed>(autoPlay ? 1 : 60);
  const last = useRef<number | null>(null);

  const setT = useCallback((v: number) => setTState(Math.max(0, Math.min(duration, v))), [duration]);

  useEffect(() => {
    if (!playing) {
      last.current = null;
      return;
    }
    let raf = 0;
    const step = (now: number) => {
      if (last.current !== null) {
        const dt = ((now - last.current) / 1000) * speed;
        setTState((prev) => {
          const next = prev + dt;
          if (next >= duration) {
            setPlaying(false);
            return duration;
          }
          return next;
        });
      }
      last.current = now;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  return { t, setT, playing, setPlaying, speed, setSpeed };
}

export type Clock = ReturnType<typeof useClock>;
