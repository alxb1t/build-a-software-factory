import type { Dish } from "./dishes";

export type CartLine = { dish: Dish; qty: number };
/** The cart by dish id, in the order the dishes were added. */
export type Cart = Record<string, CartLine>;

export const cartLines = (cart: Cart): CartLine[] => Object.values(cart).filter((l) => l.qty > 0);

export const cartCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.qty, 0);

/** The subtotal in cents, counting each dish by its quantity; a dish with its price on request adds nothing until it is priced. */
export const subtotal = (lines: CartLine[]) =>
  lines.reduce((sum, l) => sum + (l.dish.priceOnRequest ? 0 : l.dish.priceCents * l.qty), 0);

export const addOne = (cart: Cart, dish: Dish): Cart => ({
  ...cart,
  [dish.id]: { dish, qty: (cart[dish.id]?.qty ?? 0) + 1 },
});

export function setQty(cart: Cart, id: string, qty: number): Cart {
  const next = { ...cart };
  const line = next[id];
  if (!line) return cart;
  if (qty <= 0) delete next[id];
  else next[id] = { ...line, qty };
  return next;
}
