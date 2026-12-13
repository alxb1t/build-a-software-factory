"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { addOne, type Cart, cartLines, setQty } from "@/lib/cart";
import { cartSync } from "@/lib/cart-storage";
import { DISHES, type Dish } from "@/lib/dishes";
import type { MenuPage } from "@/lib/menu";
import { SORT_OPTIONS, type SortKey } from "@/lib/sort";
import { dishCount } from "@/lib/text";
import { DishCard } from "./DishCard";
import { CartPanel } from "./CartPanel";
import { BagIcon, ChevronIcon, ClockIcon, LogoMark, SearchIcon } from "./icons";

export function Menu() {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("recommended");
  const [page, setPage] = useState(1);
  const [cart, setCart] = useState<Cart>({});
  const [cartOpen, setCartOpen] = useState(false);
  const sync = useRef<ReturnType<typeof cartSync> | null>(null);

  useEffect(() => {
    sync.current?.store(cart);
  }, [cart]);

  useEffect(() => {
    sync.current = cartSync(browserStorage(), DISHES);
    setCart(sync.current.load());
    return () => {
      sync.current = null;
    };
  }, []);
  // Demo adds here: const [category, setCategory] = useState<Category | "all">("all");

  const menu = useMenu(query, sort, page);
  const visible = menu?.dishes ?? [];
  const total = menu?.total ?? 0;
  const pageCount = menu?.pageCount ?? 1;
  const current = menu?.page ?? 1;

  const lines = cartLines(cart);
  const count = lines.length;

  const addToCart = useCallback((dish: Dish) => setCart((c) => addOne(c, dish)), []);
  const changeQty = useCallback((id: string, qty: number) => setCart((c) => setQty(c, id, qty)), []);
  const closeCart = useCallback(() => setCartOpen(false), []);

  return (
    <div className="min-h-dvh bg-cream-50 font-sans text-ink-900">
      {/* Header · 84 px desktop */}
      <header className="border-b border-sand-200 bg-white">
        <div className="mx-auto flex max-w-[1232px] flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3 sm:px-8 sm:py-4">
          <a href="/" className="flex items-center gap-2.5 sm:gap-3" aria-label="Thessaloniki Bites, home">
            <LogoMark className="size-10 sm:size-12" />
            <span className="whitespace-nowrap text-xl font-extrabold leading-6 tracking-[-0.015em] sm:text-2xl sm:leading-7">
              Thessaloniki <span className="text-sea-700">Bites</span>
            </span>
          </a>

          <div className="relative order-last w-full sm:order-none sm:w-auto sm:max-w-[560px] sm:flex-[1_1_320px]">
            <label htmlFor="dish-search" className="sr-only">
              Search dishes
            </label>
            <SearchIcon className="pointer-events-none absolute left-4 top-3.5 size-5 text-ink-700 sm:left-[18px] sm:top-[15px] sm:size-[22px]" />
            <input
              id="dish-search"
              type="search"
              autoComplete="off"
              placeholder="Search bougatsa, gyros, frappé…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              className="h-12 w-full rounded-control border-2 border-sand-200 bg-cream-50 pl-[46px] pr-4 text-[17px] font-medium placeholder:text-ink-500 focus:border-sea-700 focus:bg-white focus:shadow-[0_0_0_4px_var(--color-sea-100)] focus:outline-none sm:h-[52px] sm:pl-[52px] sm:text-lg"
            />
          </div>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label={`Open cart, ${count} items`}
            className="relative ml-auto inline-flex size-12 items-center justify-center gap-2.5 rounded-control bg-sea-700 text-lg font-bold text-white hover:bg-sea-800 sm:h-[52px] sm:w-auto sm:pl-4 sm:pr-3.5"
          >
            <BagIcon className="size-6" />
            <span className="hidden sm:inline">Cart</span>
            <span className="absolute -right-1.5 -top-1.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-white bg-honey-400 px-1.5 text-[13px] font-extrabold text-ink-900 sm:static sm:h-[30px] sm:min-w-[30px] sm:border-0 sm:px-2 sm:text-base">
              {count}
            </span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1232px] px-4 sm:px-8">
        {/* Hero strip */}
        <section aria-label="Welcome" className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-[20px] bg-honey-100 px-5 py-[18px] sm:mt-7 sm:rounded-hero sm:px-9 sm:py-7">
          <div className="flex min-w-0 flex-[1_1_480px] flex-col gap-2 sm:gap-2.5">
            <h1 className="text-2xl font-extrabold leading-[30px] tracking-[-0.02em] sm:text-display">
              Kalimera! What are you craving today?
            </h1>
            <p className="flex items-start gap-2 text-base font-bold leading-[22px] text-sea-700 sm:items-center sm:gap-2.5 sm:text-[19px] sm:leading-[26px]">
              <ClockIcon className="size-[22px] flex-none sm:size-6" />
              Delivered across Thessaloniki in 30 minutes
            </p>
          </div>
          <WhiteTower className="hidden h-[104px] w-[280px] flex-none md:block" />
        </section>

        {/* Toolbar */}
        <section id="menu" aria-label="Menu" className="pt-5 sm:pt-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 aria-live="polite" className="text-[22px] font-extrabold leading-7 sm:text-heading sm:tracking-[-0.01em]">
              {dishCount(total)}
            </h2>
            <div className="flex items-center gap-3">
              <label htmlFor="dish-sort" className="sr-only text-[17px] font-semibold text-ink-700 sm:not-sr-only">
                Sort by
              </label>
              <div className="relative">
                <select
                  id="dish-sort"
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as SortKey);
                    setPage(1);
                  }}
                  className="h-11 min-w-[180px] cursor-pointer appearance-none rounded-xl border-2 border-sand-200 bg-white pl-3.5 pr-10 text-base font-bold sm:h-[52px] sm:min-w-[240px] sm:rounded-control sm:pl-4 sm:pr-12 sm:text-lg"
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <ChevronIcon className="pointer-events-none absolute right-3.5 top-[13px] size-[18px] sm:right-[18px] sm:top-4 sm:size-5" />
              </div>
            </div>
          </div>

          {/* Demo adds here: <CategoryChips value={category} onChange={(c) => { setCategory(c); setPage(1); }} /> */}

          {/* Grid · 4 × 277 px at 1280, 20 px gap; one column of row cards on phones */}
          {menu === null ? null : total > 0 ? (
            <ul className="mt-4 grid grid-cols-1 gap-3 sm:mt-6 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))] sm:gap-5">
              {visible.map((dish, i) => (
                <li key={dish.id}>
                  <DishCard dish={dish} onAdd={addToCart} priority={i < 4} />
                </li>
              ))}
            </ul>
          ) : (
            <NoResults
              query={query}
              onPick={(q) => setQuery(q)}
              onClear={() => setQuery("")}
            />
          )}

          {pageCount > 1 && (
            <Pagination page={current} pageCount={pageCount} onChange={(p) => { setPage(p); document.getElementById("menu")?.scrollIntoView({ behavior: "smooth" }); }} />
          )}
        </section>
      </main>

      <footer className="mt-14 border-t border-sand-200 bg-white">
        <div className="mx-auto flex max-w-[1232px] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-6 text-sm leading-5 text-ink-700 sm:px-8 sm:py-7 sm:text-meta">
          <div className="flex items-center gap-2.5">
            <LogoMark className="size-7" />
            <span className="font-extrabold text-ink-900">Thessaloniki Bites</span>
            <span className="hidden sm:inline">Street food from Ano Poli to Kalamaria</span>
          </div>
          <nav aria-label="Footer" className="flex gap-5 sm:gap-6">
            {["About", "Help", "Terms", "Privacy"].map((l) => (
              <a key={l} href="#" className="underline-offset-2 hover:underline">
                {l}
              </a>
            ))}
          </nav>
          <span>© 2026 · Demo app, sample prices</span>
        </div>
      </footer>

      <CartPanel open={cartOpen} lines={lines} onClose={closeCart} onChangeQty={changeQty} />
    </div>
  );
}

function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** One page of the menu from GET /api/dishes; null until the first answer. */
function useMenu(query: string, sort: SortKey, page: number): MenuPage | null {
  const [menu, setMenu] = useState<MenuPage | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ q: query, sort, page: String(page) });
    fetch(`/api/dishes?${params}`, { signal: controller.signal })
      .then((r) => r.json() as Promise<MenuPage>)
      .then(setMenu)
      .catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === "AbortError")) throw e;
      });
    return () => controller.abort();
  }, [query, sort, page]);
  return menu;
}

function Pagination({ page, pageCount, onChange }: { page: number; pageCount: number; onChange: (p: number) => void }) {
  const edge =
    "inline-flex h-12 items-center gap-1.5 rounded-control border-2 border-sand-200 bg-white text-[17px] font-bold disabled:opacity-40 sm:h-[52px]";
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-center gap-2 pb-2 pt-6 sm:pt-10">
      <button type="button" disabled={page === 1} onClick={() => onChange(page - 1)} className={`${edge} w-12 justify-center sm:w-auto sm:pl-3.5 sm:pr-5`} aria-label="Previous page">
        <ChevronIcon direction="left" className="size-5" />
        <span className="hidden sm:inline">Previous</span>
      </button>
      {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          aria-current={n === page ? "page" : undefined}
          aria-label={`Page ${n}`}
          className={`size-12 rounded-control border-2 text-lg font-extrabold sm:size-[52px] ${
            n === page ? "border-sea-700 bg-sea-700 text-white" : "border-sand-200 bg-white text-ink-900"
          }`}
        >
          {n}
        </button>
      ))}
      <button type="button" disabled={page === pageCount} onClick={() => onChange(page + 1)} className={`${edge} w-12 justify-center sm:w-auto sm:pl-5 sm:pr-3.5`} aria-label="Next page">
        <span className="hidden sm:inline">Next</span>
        <ChevronIcon direction="right" className="size-5" />
      </button>
    </nav>
  );
}

function NoResults({ query, onPick, onClear }: { query: string; onPick: (q: string) => void; onClear: () => void }) {
  return (
    <div className="mt-6 flex flex-col items-center gap-3 rounded-hero border border-line bg-white px-6 py-12 text-center sm:px-8 sm:py-16">
      <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true">
        <circle cx="56" cy="56" r="56" fill="#FBEACB" />
        <circle cx="50" cy="50" r="22" fill="#fff" stroke="#0C5A5E" strokeWidth="5" />
        <path d="M66 66l16 16" stroke="#0C5A5E" strokeWidth="7" strokeLinecap="round" />
        <circle cx="50" cy="50" r="9" fill="none" stroke="#F2B33D" strokeWidth="5" />
      </svg>
      <h3 className="mt-3 text-[24px] font-extrabold leading-[30px] tracking-[-0.01em] sm:text-[30px] sm:leading-9">
        No dishes match ‘{query}’
      </h3>
      <p className="max-w-[520px] text-body-lg font-normal text-ink-700">Not on our menu yet. Try one of the city’s favourites instead:</p>
      <div className="mt-3 flex flex-wrap justify-center gap-3">
        {["Gyros", "Bougatsa", "Frappé"].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s.toLocaleLowerCase("el"))}
            className="h-[46px] rounded-full border-2 border-sand-200 bg-white px-5 text-[17px] font-bold hover:border-sea-700"
          >
            {s}
          </button>
        ))}
      </div>
      <button type="button" onClick={onClear} className="mt-4 h-[52px] rounded-control bg-sea-700 px-6 text-label-lg text-white hover:bg-sea-800">
        Clear search
      </button>
    </div>
  );
}

function WhiteTower({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 280 104" className={className} aria-hidden="true">
      <circle cx="226" cy="34" r="20" fill="#F2B33D" />
      <path d="M30 30c4-3 8-3 12 0M44 22c3-2 6-2 9 0" fill="none" stroke="#0C5A5E" strokeWidth="2.5" strokeLinecap="round" />
      <g fill="#fff" stroke="#0C5A5E" strokeWidth="3" strokeLinejoin="round">
        <path d="M112 24h8v-6h6v6h8v-6h6v6h8v-6h6v6h8v66h-50z" />
        <path d="M124 24v-12h26v12" />
      </g>
      <g fill="#0C5A5E">
        <rect x="120" y="13" width="4" height="5" />
        <rect x="130" y="13" width="4" height="5" />
        <rect x="140" y="13" width="4" height="5" />
        <rect x="150" y="13" width="4" height="5" />
        <rect x="132" y="38" width="10" height="12" rx="5" />
        <rect x="132" y="62" width="10" height="12" rx="5" />
        <rect x="114" y="54" width="46" height="3" />
      </g>
      <path
        d="M0 92c10 0 10-6 20-6s10 6 20 6 10-6 20-6 10 6 20 6 10-6 20-6 10 6 20 6 10-6 20-6 10 6 20 6 10-6 20-6 10 6 20 6 10-6 20-6 10 6 20 6 10-6 20-6 10 6 20 6"
        fill="none"
        stroke="#0C5A5E"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
