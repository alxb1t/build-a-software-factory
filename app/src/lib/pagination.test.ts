import { describe, expect, it } from "vitest";
import { paginate } from "./pagination";

const list = Array.from({ length: 24 }, (_, i) => i + 1);

describe("paginate", () => {
  it("cuts 24 items into two pages of 12, none repeated or missing", () => {
    const one = paginate(list, 1).items;
    const two = paginate(list, 2).items;
    expect(paginate(list, 1).pageCount).toBe(2);
    expect([...one, ...two]).toEqual(list);
  });

  it("gives the last page only what is left", () => {
    expect(paginate(list.slice(0, 13), 2).items).toEqual([13]);
  });

  it("clamps a page past the end to the last page", () => {
    expect(paginate(list, 9).current).toBe(2);
  });

  it("has one empty page for an empty list", () => {
    expect(paginate([], 1)).toEqual({ pageCount: 1, current: 1, items: [] });
  });
});
