"use client";

import { useEffect, useRef } from "react";
import type { CartLine } from "@/lib/cart";
import { cartCount, subtotal as cartSubtotal } from "@/lib/cart";
import type { Dish } from "@/lib/dishes";
import { formatPrice } from "@/lib/price";
import { FreeDeliveryNote } from "./FreeDeliveryNote";
import { ArrowIcon, CloseIcon, MinusIcon, PlusIcon } from "./icons";

type CartPanelProps = {
  open: boolean;
  lines: CartLine[];
  onClose: () => void;
  onChangeQty: (id: string, qty: number) => void;
};

/** Right slide-over (460 px) from `sm` up; bottom sheet on phones. */
export function CartPanel({ open, lines, onClose, onChangeQty }: CartPanelProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Esc" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;

  const count = cartCount(lines);
  const subtotal = cartSubtotal(lines);

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close cart"
        onClick={onClose}
        className="absolute inset-0 size-full cursor-pointer bg-ink-900/45"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        className="absolute inset-x-0 bottom-0 flex max-h-[86vh] flex-col rounded-t-hero bg-white shadow-sheet sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[460px] sm:rounded-none sm:shadow-panel"
      >
        <div className="mx-auto mt-2.5 h-[5px] w-11 rounded-full bg-sand-300 sm:hidden" aria-hidden="true" />

        <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5 sm:px-7 sm:py-6">
          <div>
            <h2 id="cart-title" className="text-[24px] font-extrabold leading-[30px] sm:text-heading">
              Your order
            </h2>
            <p className="text-sm leading-5 text-ink-500 sm:text-base sm:leading-[22px]">
              {count === 0 ? "Nothing added yet" : `${count} ${count === 1 ? "item" : "items"} · arrives in about 30 min`}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="inline-flex size-11 flex-none items-center justify-center rounded-full bg-sand-100 sm:size-12"
          >
            <CloseIcon className="size-[22px]" />
          </button>
        </header>

        {lines.length === 0 ? (
          <EmptyCart onBrowse={onClose} />
        ) : (
          <>
            <ul className="flex-1 overflow-auto px-5 sm:px-7 sm:py-1">
              {lines.map(({ dish, qty }) => (
                <li key={dish.id} className="flex gap-3 border-b border-line py-3.5 sm:gap-4 sm:py-[18px]">
                  <CategoryThumb dish={dish} />
                  <div className="flex min-w-0 flex-1 flex-col gap-2 sm:gap-2.5">
                    <div>
                      <div className="text-[17px] font-extrabold leading-[22px] sm:text-[19px] sm:leading-6">{dish.name}</div>
                      <div lang="el" className="text-sm font-medium leading-[18px] text-ink-500 sm:text-[15px] sm:leading-5">
                        {dish.greekName} · {dish.priceOnRequest ? "price on request" : `${formatPrice(dish.priceCents)} each`}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="inline-flex items-center rounded-control border-2 border-sand-200">
                        <button
                          type="button"
                          onClick={() => onChangeQty(dish.id, qty - 1)}
                          aria-label={`Remove one ${dish.name}`}
                          className="inline-flex size-11 items-center justify-center"
                        >
                          <MinusIcon className="size-5" />
                        </button>
                        <span aria-live="polite" className="min-w-8 text-center text-lg font-extrabold">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => onChangeQty(dish.id, qty + 1)}
                          aria-label={`Add one ${dish.name}`}
                          className="inline-flex size-11 items-center justify-center"
                        >
                          <PlusIcon className="size-5" />
                        </button>
                      </div>
                      <span className="text-lg font-extrabold tabular-nums sm:text-xl">
                        {dish.priceOnRequest ? "On request" : formatPrice(dish.priceCents * qty)}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <footer className="flex flex-col gap-1.5 border-t border-line px-5 pb-6 pt-4 sm:px-7 sm:pb-7 sm:pt-5">
              <div className="mb-2">
                <FreeDeliveryNote subtotalCents={subtotal} />
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-[17px] font-bold sm:text-[19px]">Subtotal</span>
                <span className="text-[26px] font-extrabold leading-8 tabular-nums sm:text-[30px] sm:leading-9">
                  {formatPrice(subtotal)}
                </span>
              </div>
              <p className="text-sm leading-5 text-ink-500 sm:text-[15px] sm:leading-[22px]">Delivery fee and tip are added at checkout.</p>
              <button
                type="button"
                className="mt-3 inline-flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-sea-700 text-[19px] font-extrabold text-white hover:bg-sea-800 sm:mt-3.5 sm:h-[60px] sm:text-xl"
              >
                Go to checkout
                <ArrowIcon className="size-[22px]" />
              </button>
            </footer>
          </>
        )}
      </aside>
    </div>
  );
}

function CategoryThumb({ dish }: { dish: Dish }) {
  const tint = {
    pies: "bg-pies text-pies-ink",
    street: "bg-street text-street-ink",
    sweets: "bg-sweets text-sweets-ink",
    drinks: "bg-drinks text-drinks-ink",
    salads: "bg-salads text-salads-ink",
  }[dish.category];
  return (
    <div className={`relative h-12 w-16 flex-none overflow-hidden rounded-thumb sm:h-[57px] sm:w-[76px] sm:rounded-xl ${tint}`}>
      {dish.photo && (
        <img src={dish.photo} alt="" className="size-full object-cover" />
      )}
    </div>
  );
}

function EmptyCart({ onBrowse }: { onBrowse: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-9 py-10 text-center">
      <svg width="140" height="140" viewBox="0 0 140 140" aria-hidden="true">
        <circle cx="70" cy="70" r="70" fill="#FBEACB" />
        <path d="M38 54h64l-5 52a6 6 0 0 1-6 5H49a6 6 0 0 1-6-5z" fill="#fff" stroke="#0C5A5E" strokeWidth="5" strokeLinejoin="round" />
        <path d="M56 54v-6a14 14 0 0 1 28 0v6" fill="none" stroke="#0C5A5E" strokeWidth="5" strokeLinecap="round" />
        <circle cx="70" cy="82" r="11" fill="none" stroke="#F2B33D" strokeWidth="6" />
      </svg>
      <h3 className="mt-3 text-heading">Your cart is empty</h3>
      <p className="max-w-80 text-body-lg font-normal text-ink-700">
        Start with a warm bougatsa. It is what Thessaloniki has for breakfast.
      </p>
      <button
        type="button"
        onClick={onBrowse}
        className="mt-4 h-[52px] rounded-control bg-sea-700 px-6 text-label-lg text-white hover:bg-sea-800"
      >
        Browse the menu
      </button>
    </div>
  );
}
