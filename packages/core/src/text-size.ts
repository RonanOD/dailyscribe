import type { TextSize } from "./types";

/** Font-size multipliers behind the dashboard's Text size setting. A4 pages
 *  shrink to fit the Kindle's screen, so on a 6" Kindle a 9.5pt summary shows
 *  at roughly half size; Large and Extra large make up for that. */
export const TEXT_SIZE_SCALE: Record<TextSize, number> = {
  standard: 1,
  large: 1.25,
  xlarge: 1.5,
};

export const TEXT_SIZES = Object.keys(TEXT_SIZE_SCALE) as TextSize[];

export function isTextSize(value: unknown): value is TextSize {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(TEXT_SIZE_SCALE, value);
}

/** The multiplier for a stored setting; anything missing or unknown is 1. */
export function textScaleFor(size: unknown): number {
  return isTextSize(size) ? TEXT_SIZE_SCALE[size] : 1;
}

/** Multiply every `fontSize` in a react-pdf style sheet by `scale` (and leave
 *  everything else alone, including line heights, which are ratios). Returns
 *  the same object when `scale` is 1. */
export function scaleFontSizes<T extends Record<string, object>>(styles: T, scale: number): T {
  if (scale === 1) return styles;
  const out: Record<string, object> = {};
  for (const [name, style] of Object.entries(styles)) {
    const fontSize = (style as { fontSize?: unknown }).fontSize;
    out[name] = typeof fontSize === "number" ? { ...style, fontSize: Math.round(fontSize * scale * 10) / 10 } : style;
  }
  return out as T;
}
