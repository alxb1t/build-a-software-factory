import { describe, expect, it } from "vitest";
import { addOne, type Cart, cartLines, subtotal } from "./cart";
import { freeDelivery } from "./delivery";
import { DISHES } from "./dishes";

const dish = (id: string) => DISHES.find((d) => d.id === id)!;
const withItems = (...ids: string[]) => ids.reduce<Cart>((cart, id) => addOne(cart, dish(id)), {});

describe("the distance to free delivery", () => {
  it("is not reached below the threshold and names the cents missing and the percent reached", () => {
    expect(freeDelivery(1270)).toEqual({ reached: false, missingCents: 230, percent: 84 });
  });

  it("is reached exactly at the threshold", () => {
    expect(freeDelivery(1500)).toEqual({ reached: true });
  });

  it("is reached above the threshold", () => {
    expect(freeDelivery(1800)).toEqual({ reached: true });
  });

  it("misses the whole threshold when nothing is priced yet", () => {
    expect(freeDelivery(0)).toEqual({ reached: false, missingCents: 1500, percent: 0 });
  });

  it("does not count dishes with their price on request toward it", () => {
    const cart = withItems("tsipouro", "tsipouro", "tsipouro", "bougatsa-cream", "bougatsa-cream", "bougatsa-cream");
    expect(freeDelivery(subtotal(cartLines(cart)))).toEqual({ reached: false, missingCents: 540, percent: 64 });
  });
});
