import { describe, expect, it } from "vitest";
import { menuPage } from "./menu";
import { dishCount } from "./text";

describe("dishCount", () => {
  it("heads a search with a single result as 1 dish", () => {
    expect(dishCount(menuPage({ q: "koulouri" }).total)).toBe("1 dish");
  });

  it("stays plural for none and for many", () => {
    expect(dishCount(0)).toBe("0 dishes");
    expect(dishCount(24)).toBe("24 dishes");
  });
});
