import { describe, expect, it } from "vitest";
import { DISHES } from "./dishes";
import { menuPage } from "./menu";

describe("menuPage", () => {
  it("gives the first 12 dishes of 24, in the recommended order", () => {
    const page = menuPage({});
    expect(page).toMatchObject({ total: 24, page: 1 });
    expect(page.dishes.map((d) => d.rank)).toEqual(DISHES.slice(0, 12).map((d) => d.rank));
  });

  it("sorts by the given key", () => {
    expect(menuPage({ sort: "rating" }).dishes[0].name).toBe("Bougatsa with cream");
  });

  it("falls back to the recommended order for an unknown sort", () => {
    expect(menuPage({ sort: "cheapest" }).dishes[0].rank).toBe(1);
  });

  it("The menu sorts by most reviewed", () => {
    expect(menuPage({ sort: "reviews" }).dishes[0].name).toBe("Koulouri");
  });
});
