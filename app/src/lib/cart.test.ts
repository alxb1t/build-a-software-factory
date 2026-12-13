import { describe, expect, it } from "vitest";
import { addOne, type Cart, cartCount, cartLines, restoreCart, saveCart, setQty, subtotal } from "./cart";
import { DISHES } from "./dishes";

const dish = (id: string) => DISHES.find((d) => d.id === id)!;
const withItems = (...ids: string[]) => ids.reduce<Cart>((cart, id) => addOne(cart, dish(id)), {});

describe("the cart", () => {
  it("adds one at a time", () => {
    expect(withItems("koulouri", "koulouri").koulouri.qty).toBe(2);
  });

  it("drops a dish whose quantity goes to zero", () => {
    expect(setQty(withItems("koulouri"), "koulouri", 0)).toEqual({});
  });

  it("leaves the cart as it is for a dish not in it", () => {
    const cart = withItems("koulouri");
    expect(setQty(cart, "frappe", 3)).toBe(cart);
  });

  it("counts the items", () => {
    expect(cartCount(cartLines(withItems("koulouri", "koulouri", "frappe")))).toBe(3);
  });

  it("adds nothing to the subtotal for a dish with its price on request", () => {
    expect(subtotal(cartLines(withItems("tsipouro", "tsipouro")))).toBe(0);
  });
});

describe("the saved cart", () => {
  const restore = (saved: unknown) => restoreCart(JSON.stringify(saved), DISHES);

  it("round-trips dishes and quantities", () => {
    const restored = restoreCart(saveCart(withItems("koulouri", "koulouri", "frappe")), DISHES);
    expect(Object.keys(restored)).toEqual(["koulouri", "frappe"]);
    expect(restored).toEqual({
      koulouri: { dish: dish("koulouri"), qty: 2 },
      frappe: { dish: dish("frappe"), qty: 1 },
    });
  });

  it("round-trips an empty cart as empty", () => {
    expect(restoreCart(saveCart({}), DISHES)).toEqual({});
  });

  it("drops a dish no longer on the menu", () => {
    const saved = [{ id: "koulouri", qty: 2 }, { id: "moussaka", qty: 1 }];
    expect(restore(saved)).toEqual({ koulouri: { dish: dish("koulouri"), qty: 2 } });
  });

  it("drops a line with a bad quantity", () => {
    const saved = [
      { id: "koulouri", qty: 0 },
      { id: "frappe", qty: -1 },
      { id: "gyros-pita", qty: 1.5 },
      { id: "tyropita", qty: "2" },
      { id: "baklava", qty: 3 },
    ];
    expect(restore(saved)).toEqual({ baklava: { dish: dish("baklava"), qty: 3 } });
  });

  it("restores an empty cart when nothing is saved", () => {
    expect(restoreCart(null, DISHES)).toEqual({});
  });

  it("restores an empty cart from an unreadable saved value", () => {
    expect(restoreCart("not json", DISHES)).toEqual({});
    expect(restore({ koulouri: 2 })).toEqual({});
  });
});
