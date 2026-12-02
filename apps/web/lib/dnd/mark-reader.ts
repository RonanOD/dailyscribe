import { DND_MOVE_CHECKBOXES, DND_MOVE_EXIT_SLOTS, type DndFieldBox } from "./layout";
import { sampleAvgGray, sampleInkFraction, type RasterPage } from "./rasterize";

/**
 * An empty checkbox (border only, per lib/plugins/dnd.tsx's `AbsCheckbox`)
 * averages ~195/255 gray at the DEFAULT_SCALE rasterize.ts renders at; a
 * synthetic pen mark drawn inside one brought that down to ~158 in testing.
 * A real handwritten tick or X will vary, but sits well below an empty box —
 * 180 leaves headroom on both sides without being so aggressive that a faint
 * mark near the border misses. Revisit with real mailed-back samples once
 * this ships; there's no substitute for that data.
 */
const CHECKBOX_DARKNESS_THRESHOLD = 180;

/**
 * The average above misses a thin tick in a larger box: on the novel's 22pt
 * Done box a 1-1.5pt checkmark averaged 191-197, so a real ticked Done page
 * was read as blank (Dec 2026). So a box also counts as marked when enough
 * of its inside (border excluded) is clearly dark ink. An empty box's inside
 * is pure white (0%); that thin checkmark covers about 7-10%.
 */
const CHECKBOX_INK_FRACTION = 0.03;

export interface CheckboxRead {
  id: string;
  marked: boolean;
  /** Diagnostic — not used by the engine, but useful if the threshold above
   *  ever needs retuning against real submissions. */
  avgGray: number;
  /** Diagnostic: share of dark pixels inside the border (see CHECKBOX_INK_FRACTION). */
  ink: number;
}

/** Deterministic, no-AI read of checkboxes: just pixel darkness in each box's
 *  known region. Defaults to every box on the move page (actions and exit
 *  slots); see DND_MOVE_CHECKBOXES / DND_MOVE_EXIT_SLOTS for layout. */
export function readCheckboxes(
  raster: RasterPage,
  fields: DndFieldBox[] = [...DND_MOVE_CHECKBOXES, ...DND_MOVE_EXIT_SLOTS],
  /** Also count a box as marked by CHECKBOX_INK_FRACTION. Only for boxes that
   *  are always printed on clear ground: DnD's first-adventure page has form
   *  text where the keep-hero box would be, which this would read as a tick. */
  opts: { inkCheck?: boolean } = {},
): CheckboxRead[] {
  return fields.map((field) => {
    const avgGray = sampleAvgGray(raster, field);
    const ink = sampleInkFraction(raster, field);
    return { id: field.id, marked: avgGray < CHECKBOX_DARKNESS_THRESHOLD || (opts.inkCheck === true && ink >= CHECKBOX_INK_FRACTION), avgGray, ink };
  });
}
