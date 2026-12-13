import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { addOne, type Cart, cartLines, subtotal } from "@/lib/cart";
import { DISHES } from "@/lib/dishes";
import { formatPrice } from "@/lib/price";
import { FreeDeliveryNote } from "./FreeDeliveryNote";

const dish = (id: string) => DISHES.find((d) => d.id === id)!;
const withItems = (...ids: string[]) => ids.reduce<Cart>((cart, id) => addOne(cart, dish(id)), {});
const draw = (subtotalCents: number) => renderToStaticMarkup(createElement(FreeDeliveryNote, { subtotalCents }));

describe("the free delivery note", () => {
  it("names the amount missing and shows the bar below the threshold", () => {
    const html = draw(1270);
    expect(html).toContain(`Add ${formatPrice(230)} more for free delivery`);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="84"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="100"');
  });

  it("says free delivery and shows no bar at the threshold", () => {
    const html = draw(1500);
    expect(html).toContain("Free delivery");
    expect(html).not.toContain("more for free delivery");
    expect(html).not.toContain('role="progressbar"');
  });

  it("says free delivery and shows no bar above the threshold", () => {
    const html = draw(2000);
    expect(html).toContain("Free delivery");
    expect(html).not.toContain("more for free delivery");
    expect(html).not.toContain('role="progressbar"');
  });

  it("misses the whole threshold with an empty bar when the cart holds only dishes with their price on request", () => {
    const html = draw(subtotal(cartLines(withItems("tsipouro", "tsipouro"))));
    expect(html).toContain(`Add ${formatPrice(1500)} more for free delivery`);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="0"');
  });
});
