import { describe, expect, it } from "vitest";
import { isTextSize, scaleFontSizes, textScaleFor } from "./text-size";

describe("text size", () => {
  it("maps settings to multipliers, defaulting to 1", () => {
    expect(textScaleFor("large")).toBe(1.25);
    expect(textScaleFor("xlarge")).toBe(1.5);
    expect(textScaleFor(undefined)).toBe(1);
    expect(textScaleFor("huge")).toBe(1);
    expect(textScaleFor("toString")).toBe(1);
    expect(isTextSize("standard")).toBe(true);
  });

  it("scales only fontSize, and returns the same sheet at 1", () => {
    const sheet = { a: { fontSize: 10, lineHeight: 1.4, marginTop: 2 }, b: { padding: 4 } };
    expect(scaleFontSizes(sheet, 1)).toBe(sheet);
    expect(scaleFontSizes(sheet, 1.25)).toEqual({ a: { fontSize: 12.5, lineHeight: 1.4, marginTop: 2 }, b: { padding: 4 } });
    expect(sheet.a.fontSize).toBe(10);
  });
});
