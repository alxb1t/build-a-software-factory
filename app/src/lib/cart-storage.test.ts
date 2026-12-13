import { describe, expect, it } from "vitest";
import { addOne, type Cart } from "./cart";
import { CART_KEY, type CartStorage, cartSync, loadCart, storeCart } from "./cart-storage";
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

describe("the menu page's cart sync", () => {
  it("does not wipe the stored cart when the first render stores before loading", () => {
    const { values, storage } = fakeStorage();
    storeCart(storage, twoKoulouri);
    const before = values.get(CART_KEY);
    const sync = cartSync(storage, DISHES);
    sync.store({});
    expect(values.get(CART_KEY)).toBe(before);
    expect(sync.load()).toEqual({ koulouri: { dish: koulouri, qty: 2 } });
  });

  it("restores the cart after a reload once changes after the load are stored", () => {
    const { storage } = fakeStorage();
    storeCart(storage, twoKoulouri);
    const sync = cartSync(storage, DISHES);
    const loaded = sync.load();
    const changed = addOne(loaded, koulouri);
    sync.store(changed);
    expect(cartSync(storage, DISHES).load()).toEqual({ koulouri: { dish: koulouri, qty: 3 } });
  });
});
