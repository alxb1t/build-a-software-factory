import { type Cart, restoreCart, saveCart } from "./cart";
import type { Dish } from "./dishes";

export const CART_KEY = "thessaloniki-bites:cart";
export type CartStorage = Pick<Storage, "getItem" | "setItem">;

export function loadCart(storage: CartStorage | undefined, menu: readonly Dish[]): Cart {
  try {
    return storage ? restoreCart(storage.getItem(CART_KEY), menu) : {};
  } catch {
    return {};
  }
}

export function storeCart(storage: CartStorage | undefined, cart: Cart): void {
  try {
    storage?.setItem(CART_KEY, saveCart(cart));
  } catch {
    return;
  }
}

export function cartSync(storage: CartStorage | undefined, menu: readonly Dish[]) {
  let loaded = false;
  return {
    load(): Cart {
      loaded = true;
      return loadCart(storage, menu);
    },
    store(cart: Cart): void {
      if (loaded) storeCart(storage, cart);
    },
  };
}
