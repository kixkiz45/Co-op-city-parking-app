import type { Mode } from "../contract/types";
import { MODE_LABEL } from "../domain/labels";

/** FR-01: an unmistakable evidence-mode label on every map, list and detail. */
export function ModeLabel({ mode, detail }: { mode: Mode; detail?: string }) {
  return (
    <span className={`mode-label mode-${mode}`} data-mode={mode}>
      <span className="mode-name">{MODE_LABEL[mode]}</span>
      <span className="mode-synthetic">synthetic</span>
      {detail ? <span className="mode-detail">{detail}</span> : null}
    </span>
  );
}
