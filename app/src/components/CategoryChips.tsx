import { CATEGORIES, type Category, DISHES } from "@/lib/dishes";

type CategoryChipsProps = {
  value: Category | "all";
  onChange: (value: Category | "all") => void;
};

/**
 * Category filter chips · added live in the demo.
 * Place between the toolbar and the grid: mt-5 (20 px) under the toolbar, grid keeps mt-6 (24 px).
 * Desktop wraps; mobile is one horizontally scrolling row with 44 px chips.
 */
export function CategoryChips({ value, onChange }: CategoryChipsProps) {
  return (
    <div
      role="group"
      aria-label="Filter by category"
      className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:mt-5 sm:flex-wrap sm:gap-3 sm:overflow-visible sm:px-0"
    >
      {CATEGORIES.map(({ id, label }) => {
        const selected = value === id;
        const count = id === "all" ? DISHES.length : DISHES.filter((d) => d.category === id).length;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(id)}
            className={`inline-flex h-11 flex-none items-center gap-2 rounded-full border-2 px-4 text-base sm:h-[46px] sm:px-5 sm:text-[17px] ${
              selected
                ? "border-honey-400 bg-honey-400 font-extrabold text-ink-900"
                : "border-sand-200 bg-white font-bold text-ink-900 hover:border-sea-700"
            }`}
          >
            {label}
            <span className={`text-[15px] ${selected ? "font-bold text-ink-700" : "font-semibold text-ink-500"}`}>{count}</span>
          </button>
        );
      })}
    </div>
  );
}
