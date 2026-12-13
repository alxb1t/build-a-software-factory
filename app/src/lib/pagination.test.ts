import { describe, expect, it } from "vitest";
import { paginate } from "./pagination";

const list = Array.from({ length: 24 }, (_, i) => i + 1);

describe("paginate", () => {
  it("gives the last page only what is left", () => {
    expect(paginate(list.slice(0, 13), 2).items).toEqual([13]);
  });

  it("adds no empty page after a list that fills the last page", () => {
    expect(paginate(list, 1).pageCount).toBe(2);
    expect(paginate(list, 3)).toMatchObject({ pageCount: 2, current: 2 });
  });

  it("has one empty page for an empty list", () => {
    expect(paginate([], 1)).toEqual({ pageCount: 1, current: 1, items: [] });
  });
});
