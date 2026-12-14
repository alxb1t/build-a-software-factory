# A "Most reviewed" sort for the menu and the API

## Why

A newcomer to the city wants to see the dishes most people have tried. The menu sorts by Recommended, price and Rating, but not by how many reviews a dish has.

## What Changes

- A new sort key `reviews` in `app/src/lib/sort.ts`: the dish with the most reviews first (D1, D3).
- On a tie in reviews, the higher rating first (D2).
- On a tie in both reviews and rating, the recommended order, by `rank` (D5).
- A new entry in `SORT_OPTIONS`, `{ value: "reviews", label: "Most reviewed" }`, placed last, after Rating (D4). The sort select in `Menu.tsx` renders one option per entry, so it shows there with no change to the component.
- `GET /api/dishes?sort=reviews` sorts by most reviewed: `menuPage` accepts any key in `SORT_OPTIONS`, so the route needs no change.

## Not in this

- The "Price low to high" sort compares prices as strings (`localeCompare` on `String(price)`), so 1000 cents sorts before 320; that is issue 1.
- Search, sort and page in the URL; that is issue 16.
- Any change to the dish data, the card or the sort select component.
