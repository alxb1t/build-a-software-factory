# The cart shows how far it is from free delivery

## Why

A customer cannot see how much more to add to get free delivery. Delivery is free from 15,00 €; the cart should say how far the order is from it, and when it is there.

## What Changes

- Delivery is free from a cart subtotal of 15,00 € (1500 cents), a single constant in `app/src/lib/delivery.ts`.
- The subtotal counts each priced dish by its quantity: two Gyros pita at 3,90 € make 7,80 €. Today `subtotal` in `app/src/lib/cart.ts` adds each line's price once, whatever its quantity, so the distance to free delivery would be wrong.
- Dishes with their price on request add nothing to the subtotal, and so nothing toward free delivery (as today).
- Below 15,00 €, the cart's footer shows "Add 2,30 € more for free delivery" (the amount is 15,00 € less the subtotal, written by `formatPrice`) and a progress bar filled to the share of 15,00 € reached.
- At or above 15,00 €, the cart's footer shows "Free delivery" and no progress bar.

## Not in this

- Charging or waiving a delivery fee at checkout: there is no checkout yet; the line "Delivery fee and tip are added at checkout." stays.
- A threshold set per area, per time, or from the server.
- Showing the note anywhere but the open cart: not on the cart button, not on dish cards, not in an empty cart.
