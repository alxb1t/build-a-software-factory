import { DISHES, type Dish } from "./dishes";
import { paginate } from "./pagination";
import { searchDishes } from "./search";
import { SORT_OPTIONS, type SortKey, sortDishes } from "./sort";

export type MenuQuery = { q?: string; sort?: string; page?: number };
export type MenuPage = { dishes: Dish[]; total: number; page: number; pageCount: number };

const isSortKey = (s: string | undefined): s is SortKey => SORT_OPTIONS.some((o) => o.value === s);

/** One page of the menu: searched, then sorted, then cut. An unknown sort falls back to Recommended. */
export function menuPage({ q = "", sort, page = 1 }: MenuQuery, dishes: Dish[] = DISHES): MenuPage {
  const results = sortDishes(searchDishes(dishes, q), isSortKey(sort) ? sort : "recommended");
  const { items, current, pageCount } = paginate(results, page);
  return { dishes: items, total: results.length, page: current, pageCount };
}
