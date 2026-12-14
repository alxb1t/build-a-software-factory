# A "Most reviewed" sort for the menu and the API

## Why

A newcomer to the city wants to see the dishes most people have tried. The menu sorts by recommendation, price and rating, but not by how many people reviewed a dish.

## What Changes

- A new sort key `reviews` orders dishes by their number of reviews, the most first (D2, D3).
- On a tie in reviews, the dish with the higher rating comes first (D2).
- On a tie in both reviews and rating, the dishes keep the Recommended order, by `rank`, so the order is the same on every run (D4).
- The sort dropdown offers the option with the label **Most reviewed** (D1), as a new entry of `SORT_OPTIONS` in `app/src/lib/sort.ts`.
- `menuPage` accepts `reviews`, so `GET /api/dishes?sort=reviews` returns the dishes in that order; the route itself does not change.

## Not in this

- Putting search, sort and page in the URL (issue 16).
- The "Price low to high" order, which compares prices as strings in `sortDishes` (issue 1).
- Any change to the fallback to Recommended for an unknown sort key.
