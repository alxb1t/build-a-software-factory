import { describe, expect, it } from "vitest";
import { DISHES } from "./dishes";
import { searchDishes } from "./search";

const names = (query: string) => searchDishes(DISHES, query).map((d) => d.name);

describe("searchDishes", () => {
  it("finds a dish whatever the case", () => {
    expect(names("GYROS")).toContain("Gyros pita");
  });

  it("finds a dish without its accents", () => {
    expect(names("frappe")).toContain("Frappé");
  });

  it("finds a dish by its Greek name, without accents or capitals", () => {
    expect(names("μπουγατσα")).toEqual(["Bougatsa with cream", "Bougatsa with cheese"]);
  });

  it("finds a dish by its description", () => {
    expect(names("sesame")).toEqual(["Koulouri"]);
  });

  it("returns every dish for an empty or blank query", () => {
    expect(searchDishes(DISHES, "  ")).toHaveLength(DISHES.length);
  });

  it("returns nothing when nothing matches", () => {
    expect(names("pizza")).toEqual([]);
  });
});
