import type { Band } from "../domain/forecast";
import type { ObservedStatus } from "../domain/observations";

/** Every state has a glyph and a word, never colour alone (VIS-07, NFR-03). */
export const STATUS_META: Record<ObservedStatus, { glyph: string; label: string; cls: string }> = {
  free: { glyph: "●", label: "Open", cls: "st-free" },
  full: { glyph: "■", label: "Full", cls: "st-full" },
  partial: { glyph: "◐", label: "Partial view", cls: "st-partial" },
  stale: { glyph: "◷", label: "Stale", cls: "st-stale" },
  unknown: { glyph: "?", label: "Unknown", cls: "st-unknown" },
};

export const BAND_META: Record<Band, { glyph: string; label: string; cls: string }> = {
  high: { glyph: "▲", label: "High", cls: "band-high" },
  medium: { glyph: "◆", label: "Medium", cls: "band-medium" },
  low: { glyph: "▼", label: "Low", cls: "band-low" },
  unknown: { glyph: "?", label: "Not enough data", cls: "band-unknown" },
};

export const pct = (p: number) => `${Math.round(p * 100)}%`;
