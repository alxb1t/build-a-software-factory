import { describe, expect, it } from "vitest";
import { DISHES } from "./dishes";
import { SORT_OPTIONS, sortDishes } from "./sort";

const prices = (sort: "price-asc" | "price-desc") =>
  sortDishes(DISHES, sort).map((d) => (d.priceOnRequest ? null : d.priceCents));

describe("sortDishes", () => {
  it("sorts by price high to low", () => {
    const priced = prices("price-desc").filter((p) => p !== null);
    expect(priced).toEqual([...priced].sort((a, b) => b - a));
  });

  it("puts a dish with its price on request last, both ways", () => {
    expect(prices("price-asc").at(-1)).toBeNull();
    expect(prices("price-desc").at(-1)).toBeNull();
  });

  it("sorts by rating, the most reviews first on a tie", () => {
    const sorted = sortDishes(DISHES, "rating");
    for (let i = 1; i < sorted.length; i++) {
      const [a, b] = [sorted[i - 1], sorted[i]];
      expect(a.rating > b.rating || (a.rating === b.rating && a.reviews >= b.reviews)).toBe(true);
    }
  });

  it("keeps the recommended order by rank", () => {
    expect(sortDishes(DISHES, "recommended").map((d) => d.rank)).toEqual(DISHES.map((_, i) => i + 1));
  });

  it("sorts by most reviewed, Koulouri and then Gyros pita first", () => {
    const sorted = sortDishes(DISHES, "reviews");
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i - 1].reviews).toBeGreaterThanOrEqual(sorted[i].reviews);
    }
    expect(sorted.slice(0, 2).map((d) => d.name)).toEqual(["Koulouri", "Gyros pita"]);
  });

  it("offers Most reviewed as the last sort option, after Rating", () => {
    expect(SORT_OPTIONS.at(-1)).toEqual({ value: "reviews", label: "Most reviewed" });
    expect(SORT_OPTIONS.at(-2)?.value).toBe("rating");
  });

  it("puts the higher rating first on a tie in reviews", () => {
    const list = [
      { ...DISHES[0], id: "lower", reviews: 10, rating: 4.5, rank: 1 },
      { ...DISHES[0], id: "higher", reviews: 10, rating: 4.8, rank: 2 },
    ];
    expect(sortDishes(list, "reviews").map((d) => d.id)).toEqual(["higher", "lower"]);
  });

  it("keeps the recommended order on a tie in reviews and rating", () => {
    const list = [
      { ...DISHES[0], id: "seventh", reviews: 10, rating: 4.5, rank: 7 },
      { ...DISHES[0], id: "second", reviews: 10, rating: 4.5, rank: 2 },
    ];
    expect(sortDishes(list, "reviews").map((d) => d.id)).toEqual(["second", "seventh"]);
  });

  it("does not change the list it is given when sorting by reviews", () => {
    const before = DISHES.map((d) => d.id);
    sortDishes(DISHES, "reviews");
    expect(DISHES.map((d) => d.id)).toEqual(before);
  });

  it("does not change the list it is given", () => {
    const before = DISHES.map((d) => d.id);
    sortDishes(DISHES, "price-desc");
    expect(DISHES.map((d) => d.id)).toEqual(before);
  });
});
