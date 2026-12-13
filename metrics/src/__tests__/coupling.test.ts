import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { couplingOf, type Cruise, scanCoupling } from "../coupling.js";
import { CONFIG, type Scratch, scratch } from "./scratch.js";

type Module = Cruise["modules"][number];
const module = (source: string, imports: (string | { resolved: string; circular: true })[]): Module => ({
  source,
  dependencies: imports.map((to) => (typeof to === "string" ? { resolved: to } : to)),
});

describe("couplingOf", () => {
  const A = "src/a.ts";
  const B = "src/b.ts";
  const C = "src/c.ts";
  const MAIN = "src/main.ts";
  const PRODUCTION = new Set([A, B, C, MAIN]);

  it("counts the modules and the mean of the modules each imports", () => {
    const report = { modules: [module(MAIN, [A, C]), module(A, [B, C]), module(B, []), module(C, [])] };
    expect(couplingOf(report, PRODUCTION)).toEqual({ modules: 4, cycles: 0, meanFanOut: 1 });
  });

  it("counts the modules that are in an import cycle", () => {
    const report = { modules: [module(A, [{ resolved: B, circular: true }]), module(B, [{ resolved: A, circular: true }]), module(C, [A])] };
    expect(couplingOf(report, PRODUCTION)).toMatchObject({ cycles: 2 });
  });

  it("leaves out what is not production code: a test, a package, a stylesheet; and counts a module imported twice once", () => {
    const report = {
      modules: [
        module(A, [B, B, "node_modules/react/index.js", "src/app.css"]),
        module(B, []),
        module("src/a.test.ts", [A, { resolved: B, circular: true }]),
        module("node_modules/react/index.js", []),
      ],
    };
    expect(couplingOf(report, PRODUCTION)).toEqual({ modules: 2, cycles: 0, meanFanOut: 0.5 });
  });

  it("is all zeros for no modules", () => {
    expect(couplingOf({ modules: [] }, PRODUCTION)).toEqual({ modules: 0, cycles: 0, meanFanOut: 0 });
  });
});

describe("scanCoupling, in a tree whose code imports through a tsconfig alias", () => {
  let tree: Scratch;
  const config = { ...CONFIG, code: ["web/src"], tsconfig: "web/tsconfig.json" };
  const production = ["web/src/lib/a.ts", "web/src/lib/b.ts", "web/src/lib/c.ts", "web/src/main.ts"];
  beforeAll(() => {
    tree = scratch();
    tree.write(
      "web/tsconfig.json",
      JSON.stringify({ compilerOptions: { module: "ESNext", moduleResolution: "bundler", strict: true, paths: { "@/*": ["./src/*"] } }, include: ["src"] }),
    );
    tree.write("web/src/lib/a.ts", 'import { b } from "@/lib/b";\nexport const a = (): number => b() + 1;\n');
    // Imports `a.ts` back, so the two are a cycle; and `c.ts` for a type alone, which counts.
    tree.write("web/src/lib/b.ts", 'import type { C } from "./c";\nimport { a } from "@/lib/a";\nexport const b = (): number => (a ? 1 : 0);\nexport type Uses = C;\n');
    tree.write("web/src/lib/c.ts", "export interface C {\n  n: number;\n}\n");
    tree.write("web/src/lib/a.test.ts", 'import { a } from "@/lib/a";\na();\n');
    tree.write("web/src/main.ts", 'import fs from "node:fs";\nimport { a } from "@/lib/a";\nexport const main = (): number => a() + fs.constants.F_OK;\n');
  });
  afterAll(() => {
    tree.remove();
  });

  it("resolves the alias: four modules, four imports among them, a type-only import counted, the test and the built-in left out", () => {
    expect(scanCoupling(tree.root, config, production)).toMatchObject({ modules: 4, meanFanOut: 1 });
  });

  it("finds the two modules that import each other", () => {
    expect(scanCoupling(tree.root, config, production)?.cycles).toBe(2);
  });

  it("is null when the config names no tsconfig", () => {
    expect(scanCoupling(tree.root, CONFIG, production)).toBeNull();
  });

  it("says so when dependency-cruiser prints no report", () => {
    expect(() => scanCoupling(tree.root, { ...config, tsconfig: "web/missing.json" }, production)).toThrow("dependency-cruiser printed no report");
  });
});
