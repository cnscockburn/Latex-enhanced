import { describe, expect, it } from "vitest";
import { inRow, nearest } from "../src/caret";

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

describe("where the cursor goes", () => {
  it("takes the letters on its own row, not closer ones on the next", () => {
    const row = box(0, 100, 300, 119), next = box(80, 131, 90, 150);
    expect(nearest(box(85, 95, 85, 133), [next, row])).toBe(row);
  });
  it("prefers the letters beside it when several are on the row", () => {
    const near = box(50, 100, 90, 119), far = box(200, 100, 260, 119);
    expect(nearest(box(92, 95, 92, 125), [far, near])).toBe(near);
  });
  it("finds nothing on an empty line", () => { expect(nearest(box(0, 100, 0, 119), [])).toBeNull(); });
  it("sits in the middle of an empty row", () => {
    expect(inRow(box(0, 100, 0, 131), 100, 31, 19)).toBe(106);
    expect(inRow(box(0, 131, 0, 162), 100, 31, 19)).toBe(137);
  });
});
