import type { Dish } from "./dishes";

export type CartLine = { dish: Dish; qty: number };
/** The cart by dish id, in the order the dishes were added. */
export type Cart = Record<string, CartLine>;

export const cartLines = (cart: Cart): CartLine[] => Object.values(cart).filter((l) => l.qty > 0);

export const cartCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.qty, 0);

/** The subtotal in cents; a dish with its price on request adds nothing until it is priced. */
export const subtotal = (lines: CartLine[]) =>
  lines.reduce((sum, l) => sum + (l.dish.priceOnRequest ? 0 : l.dish.priceCents), 0);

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

export const saveCart = (cart: Cart): string =>
  JSON.stringify(cartLines(cart).map((l) => ({ id: l.dish.id, qty: l.qty })));

const parse = (saved: string): unknown => {
  try {
    return JSON.parse(saved);
  } catch {
    return null;
  }
};

export function restoreCart(saved: string | null, menu: readonly Dish[]): Cart {
  const cart: Cart = {};
  const entries = saved === null ? null : parse(saved);
  if (!Array.isArray(entries)) return cart;
  for (const entry of entries) {
    const { id, qty } = Object(entry);
    const dish = menu.find((d) => d.id === id);
    if (dish && Number.isInteger(qty) && qty > 0) cart[dish.id] = { dish, qty };
  }
  return cart;
}
