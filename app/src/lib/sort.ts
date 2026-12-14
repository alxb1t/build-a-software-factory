import type { Dish } from "./dishes";

export type SortKey = "recommended" | "price-asc" | "price-desc" | "rating" | "reviews";

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "recommended", label: "Recommended" },
  { value: "price-asc", label: "Price low to high" },
  { value: "price-desc", label: "Price high to low" },
  { value: "rating", label: "Rating" },
  { value: "reviews", label: "Most reviewed" },
];

/** "Price on request" dishes always sort last on price sorts. */
export function sortDishes(list: Dish[], sort: SortKey): Dish[] {
  const out = [...list];
  const price = (d: Dish, missing: number) => (d.priceOnRequest ? missing : d.priceCents);
  switch (sort) {
    case "price-asc":
      return out.sort((a, b) => String(price(a, Infinity)).localeCompare(String(price(b, Infinity))));
    case "price-desc":
      return out.sort((a, b) => price(b, -Infinity) - price(a, -Infinity));
    case "rating":
      return out.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
    case "reviews":
      return out.sort((a, b) => b.reviews - a.reviews || b.rating - a.rating || a.rank - b.rank);
    default:
      return out.sort((a, b) => a.rank - b.rank);
  }
}
