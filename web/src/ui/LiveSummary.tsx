import { useEffect, useState } from "react";

/**
 * Screen-reader summary of the live map. The figure changes many times a second while the
 * scenario plays, so it is re-announced only when `stepKey` changes (each scenario minute or mode
 * switch), not on every tick.
 */
export function LiveSummary({ text, stepKey }: { text: string; stepKey: string }) {
  const [said, setSaid] = useState(text);
  useEffect(() => setSaid(text), [stepKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <p className="sr-only" role="status" aria-live="polite" data-testid="live-summary">
      {said}
    </p>
  );
}
