import type { Dish } from "./dishes";

/** Case-insensitive, so "gyros" finds "Gyros". */
export const fold = (s: string) => s.toLocaleLowerCase("el");

/** The dishes whose name, Greek name or description holds the query; all of them for an empty query. */
export function searchDishes(list: Dish[], query: string): Dish[] {
  const q = fold(query.trim());
  if (!q) return list;
  return list.filter((d) => fold(`${d.name} ${d.greekName} ${d.description}`).includes(q));
}
