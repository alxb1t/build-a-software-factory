import type { Dish } from "./dishes";

/** Case- and accent-insensitive, so "frappe" finds "Frappé" and "μπουγατσα" finds "Μπουγάτσα". */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("el");

/** The dishes whose name, Greek name or description holds the query; all of them for an empty query. */
export function searchDishes(list: Dish[], query: string): Dish[] {
  const q = fold(query.trim());
  if (!q) return list;
  return list.filter((d) => fold(`${d.name} ${d.greekName} ${d.description}`).includes(q));
}
