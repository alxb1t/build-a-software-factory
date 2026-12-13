# The cart is kept in the browser and comes back after a reload

## Why

The cart lives only in React state in `src/components/Menu.tsx`, so a page refresh empties it and the customer loses their order (issue 15).

## What Changes

- The cart is saved to the browser's `localStorage`, under the key `thessaloniki-bites:cart`, each time it changes, as a list of dish ids and quantities.
- On load the saved cart is restored: each line takes the dish as the current menu (`DISHES` in `src/lib/dishes.ts`) has it, with its saved quantity, in the saved order.
- An empty cart is saved as empty and comes back empty.
- A saved line whose dish is no longer on the menu, or whose quantity is not a whole number above zero, is dropped; the rest of the cart is kept.
- A saved value that is missing, unreadable or not in the expected shape restores an empty cart, and a storage that throws on read or write is ignored, so the page never breaks.

## Not in this

- Keeping the cart across devices or accounts, or on a server.
- Expiring a saved cart after some time.
- Telling the customer that a dish was dropped from their saved cart.
- Syncing the cart between two open tabs.
