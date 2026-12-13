import { describe, expect, it } from "vitest";
import { addOne, type Cart, cartCount, cartLines, setQty, subtotal } from "./cart";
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

  it("counts two of a dish twice in the subtotal", () => {
    expect(subtotal(cartLines(withItems("gyros-pita", "gyros-pita")))).toBe(780);
  });

  it("adds up mixed lines by quantity", () => {
    expect(subtotal(cartLines(withItems("koulouri", "koulouri", "frappe")))).toBe(490);
  });

  it("adds only the priced dishes beside one with its price on request", () => {
    expect(subtotal(cartLines(withItems("tsipouro", "tsipouro", "koulouri")))).toBe(120);
  });
});
