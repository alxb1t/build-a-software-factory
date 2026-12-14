import assert from "node:assert/strict";
import { test } from "node:test";
import { forked } from "../src/repos.ts";

test("one repository written in two cases is not a fork", () => {
  assert.equal(forked({ home: "Acme/Clinic", issues: "acme/clinic" }), false);
});

test("issues in another repository than home are a fork", () => {
  assert.equal(forked({ home: "me/clinic", issues: "acme/clinic" }), true);
});

test("with an unknown home repository the run is not a fork, though the issues repository is named", () => {
  assert.equal(forked({ issues: "acme/clinic" }), false);
});
