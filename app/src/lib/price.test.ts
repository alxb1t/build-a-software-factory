import { describe, expect, it } from "vitest";
import { formatPrice } from "./price";

describe("formatPrice", () => {
  it("writes euros the Greek way: a decimal comma, the sign after", () => {
    expect(formatPrice(250)).toBe("2,50 €");
  });

  it("groups thousands with a dot", () => {
    expect(formatPrice(129900)).toBe("1.299,00 €");
  });
});
