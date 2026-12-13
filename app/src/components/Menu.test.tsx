import { afterEach, describe, expect, it, vi } from "vitest";
import { addOne } from "@/lib/cart";
import { CART_KEY, loadCart, storeCart } from "@/lib/cart-storage";
import { DISHES } from "@/lib/dishes";
import { Menu } from "./Menu";

type Effect = { run: () => void | (() => void); deps: unknown[]; cleanup?: void | (() => void) };

const hooks = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
  effects: [] as { run: () => void | (() => void); deps: unknown[] }[],
  dirty: false,
}));

vi.mock("react", async (importOriginal) => {
  const slot = (initial: unknown) => {
    const i = hooks.cursor++;
    if (i === hooks.slots.length) hooks.slots.push(initial);
    return i;
  };
  return {
    ...(await importOriginal<typeof import("react")>()),
    useState: (initial: unknown) => {
      const i = slot(initial);
      const set = (next: unknown) => {
        const value = typeof next === "function" ? next(hooks.slots[i]) : next;
        if (!Object.is(value, hooks.slots[i])) hooks.dirty = true;
        hooks.slots[i] = value;
      };
      return [hooks.slots[i], set];
    },
    useRef: (initial: unknown) => hooks.slots[slot({ current: initial })],
    useCallback: (fn: unknown) => fn,
    useEffect: (run: Effect["run"], deps: unknown[]) => void hooks.effects.push({ run, deps }),
  };
});

function render(): Effect[] {
  hooks.cursor = 0;
  hooks.effects = [];
  hooks.dirty = false;
  Menu();
  return hooks.effects;
}

function mountInStrictMode() {
  let committed = render();
  for (const effect of committed) effect.cleanup = effect.run();
  for (const effect of committed) effect.cleanup?.();
  for (const effect of committed) effect.cleanup = effect.run();
  while (hooks.dirty) {
    const next = render();
    next.forEach((effect, i) => {
      const previous = committed[i]!;
      if (effect.deps.every((dep, j) => Object.is(dep, previous.deps[j]))) {
        effect.cleanup = previous.cleanup;
      } else {
        previous.cleanup?.();
        effect.cleanup = effect.run();
      }
    });
    committed = next;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the menu page", () => {
  it("keeps the stored cart when StrictMode runs its mount effects twice", () => {
    const values = new Map<string, string>();
    const localStorage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    const koulouri = DISHES.find((d) => d.id === "koulouri")!;
    storeCart(localStorage, addOne(addOne({}, koulouri), koulouri));
    const before = values.get(CART_KEY);
    vi.stubGlobal("window", { localStorage });
    vi.stubGlobal("fetch", () => new Promise(() => {}));

    mountInStrictMode();

    expect(values.get(CART_KEY)).toBe(before);
    expect(loadCart(localStorage, DISHES)).toEqual({ koulouri: { dish: koulouri, qty: 2 } });
  });
});

describe("the menu page in a browser that blocks site data", () => {
  it("mounts with an empty cart when touching window.localStorage throws", () => {
    hooks.slots = [];
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new DOMException("denied", "SecurityError");
      },
    });
    vi.stubGlobal("fetch", () => new Promise(() => {}));

    expect(mountInStrictMode).not.toThrow();
  });
});
