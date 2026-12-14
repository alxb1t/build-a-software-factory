## 1. The `reviews` sort key in sortDishes
model: sonnet
- [x] 1.1 A failing test, in `app/src/lib/sort.test.ts`, for the scenarios "Most reviewed first" (pairwise over `DISHES`: each dish has at least as many reviews as the next, the first is Koulouri, the second Gyros pita), "A tie in reviews goes to the higher rating" and "A tie in reviews and rating keeps the recommended order" (both on a small list made by spreading `DISHES[0]` into dishes with their own `id`, `reviews`, `rating` and `rank`, given to `sortDishes` out of the expected order), and "The given list is left as it was" (sort `DISHES` by `reviews` and check its ids are unchanged)
- [x] 1.2 In `app/src/lib/sort.ts`, add `"reviews"` to `SortKey` and a `case "reviews"` to the `switch` in `sortDishes` that sorts by `b.reviews - a.reviews || b.rating - a.rating || a.rank - b.rank`; leave `SORT_OPTIONS` as it is

## 2. "Most reviewed" in the sort options, and through the API
model: sonnet
- [x] 2.1 A failing test for the scenarios "The option is last", in `app/src/lib/sort.test.ts` (the last entry of `SORT_OPTIONS` equals `{ value: "reviews", label: "Most reviewed" }` and the one before it has the value `rating`), and "The API sorts by most reviewed", in `app/src/lib/menu.test.ts` (`menuPage({ sort: "reviews" })` gives Koulouri first and Gyros pita second); the existing test of `sort: "cheapest"` stays and proves "An unknown sort still falls back"
- [x] 2.2 In `app/src/lib/sort.ts`, append `{ value: "reviews", label: "Most reviewed" }` to `SORT_OPTIONS`, after Rating; `menu.ts`, `route.ts` and `Menu.tsx` need no change
