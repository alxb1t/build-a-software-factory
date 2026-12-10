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

  it("counts the items and sums the subtotal in cents", () => {
    const lines = cartLines(withItems("koulouri", "koulouri", "frappe"));
    expect(cartCount(lines)).toBe(3);
    expect(subtotal(lines)).toBe(2 * 120 + 250);
  });

  it("adds nothing to the subtotal for a dish with its price on request", () => {
    expect(subtotal(cartLines(withItems("tsipouro", "tsipouro")))).toBe(0);
  });
});
