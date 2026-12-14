## 1. The Most reviewed order in sortDishes
model: sonnet
- [x] 1.1 A failing test: in `app/src/lib/sort.test.ts`, the scenarios "The most reviewed dish comes first" (pairwise over `DISHES`: more reviews first, or equal reviews and a rating at least as high; and Koulouri first), "A tie in reviews goes to the higher rating" and "A tie in reviews and rating keeps the Recommended order" (two dishes built by spreading a `DISHES` entry with overridden `id`, `reviews`, `rating` and `rank`, sorted in both input orders), and "The given list is not changed" for `reviews`
- [x] 1.2 In `app/src/lib/sort.ts`, add `"reviews"` to the `SortKey` union and a `case "reviews"` to `sortDishes` that sorts by `b.reviews - a.reviews || b.rating - a.rating || a.rank - b.rank`; do not add it to `SORT_OPTIONS` yet

## 2. Most reviewed in the sort options, the menu and the API
model: sonnet
- [ ] 2.1 A failing test: "The dropdown offers Most reviewed" in `app/src/lib/sort.test.ts` (`SORT_OPTIONS` contains `{ value: "reviews", label: "Most reviewed" }`); "The menu sorts by most reviewed" in `app/src/lib/menu.test.ts` (`menuPage({ sort: "reviews" }).dishes[0].name` is "Koulouri"); "The API sorts by most reviewed" in a new `app/src/app/api/dishes/route.test.ts` that calls `GET(new Request("http://localhost/api/dishes?sort=reviews"))` and reads the first dish's name from the JSON
- [ ] 2.2 In `app/src/lib/sort.ts`, add `{ value: "reviews", label: "Most reviewed" }` to `SORT_OPTIONS`, after Rating; `menuPage`, the route and the dropdown in `app/src/components/Menu.tsx` take it from there unchanged
