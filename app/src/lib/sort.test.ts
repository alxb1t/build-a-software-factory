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

  it("does not change the list it is given", () => {
    const before = DISHES.map((d) => d.id);
    sortDishes(DISHES, "price-desc");
    expect(DISHES.map((d) => d.id)).toEqual(before);
  });

  it("sorts by reviews, the most reviewed dish first", () => {
    const sorted = sortDishes(DISHES, "reviews");
    for (let i = 1; i < sorted.length; i++) {
      const [a, b] = [sorted[i - 1], sorted[i]];
      expect(a.reviews > b.reviews || (a.reviews === b.reviews && a.rating >= b.rating)).toBe(true);
    }
    expect(sorted[0].id).toBe("koulouri");
  });

  it("gives a tie in reviews to the higher rating", () => {
    const lower = { ...DISHES[0], id: "lower", reviews: 100, rating: 4.2, rank: 3 };
    const higher = { ...DISHES[0], id: "higher", reviews: 100, rating: 4.8, rank: 7 };
    for (const list of [[lower, higher], [higher, lower]]) {
      expect(sortDishes(list, "reviews").map((d) => d.id)).toEqual(["higher", "lower"]);
    }
  });

  it("keeps the recommended order on a tie in reviews and rating", () => {
    const later = { ...DISHES[0], id: "later", reviews: 100, rating: 4.5, rank: 7 };
    const sooner = { ...DISHES[0], id: "sooner", reviews: 100, rating: 4.5, rank: 3 };
    for (const list of [[later, sooner], [sooner, later]]) {
      expect(sortDishes(list, "reviews").map((d) => d.id)).toEqual(["sooner", "later"]);
    }
  });

  it("does not change the list it is given when sorting by reviews", () => {
    const before = DISHES.map((d) => d.id);
    sortDishes(DISHES, "reviews");
    expect(DISHES.map((d) => d.id)).toEqual(before);
  });
});

describe("SORT_OPTIONS", () => {
  it("The dropdown offers Most reviewed", () => {
    expect(SORT_OPTIONS).toContainEqual({ value: "reviews", label: "Most reviewed" });
  });
});
