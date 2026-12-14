import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/dishes", () => {
  it("The API sorts by most reviewed", async () => {
    const response = GET(new Request("http://localhost/api/dishes?sort=reviews"));
    expect((await response.json()).dishes[0].name).toBe("Koulouri");
  });
});
