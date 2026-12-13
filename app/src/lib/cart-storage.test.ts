import { describe, expect, it } from "vitest";
import { addOne, type Cart } from "./cart";
import { CART_KEY, type CartStorage, loadCart, storeCart } from "./cart-storage";
import { DISHES } from "./dishes";

const koulouri = DISHES.find((d) => d.id === "koulouri")!;
const twoKoulouri: Cart = addOne(addOne({}, koulouri), koulouri);

const fakeStorage = () => {
  const values = new Map<string, string>();
  const storage: CartStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
  return { values, storage };
};

const throwingStorage: CartStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("full");
  },
};

describe("the cart in storage", () => {
  it("loads back a stored cart", () => {
    const { values, storage } = fakeStorage();
    storeCart(storage, twoKoulouri);
    expect(CART_KEY).toBe("thessaloniki-bites:cart");
    expect(values.has("thessaloniki-bites:cart")).toBe(true);
    expect(loadCart(storage, DISHES)).toEqual({ koulouri: { dish: koulouri, qty: 2 } });
  });

  it("stores an emptied cart as empty", () => {
    const { storage } = fakeStorage();
    storeCart(storage, twoKoulouri);
    storeCart(storage, {});
    expect(loadCart(storage, DISHES)).toEqual({});
  });

  it("ignores a storage that throws", () => {
    expect(() => storeCart(throwingStorage, twoKoulouri)).not.toThrow();
    expect(loadCart(throwingStorage, DISHES)).toEqual({});
  });

  it("does without any storage at all", () => {
    expect(() => storeCart(undefined, twoKoulouri)).not.toThrow();
    expect(loadCart(undefined, DISHES)).toEqual({});
  });
});
