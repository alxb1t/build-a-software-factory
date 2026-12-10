import Image from "next/image";
import type { Dish } from "@/lib/dishes";
import { discountLabel } from "@/lib/discount";
import { formatPrice } from "@/lib/price";
import { formatRating } from "@/lib/rating";
import { HeartIcon, KoulouriMark, PlusIcon, StarIcon } from "./icons";

type DishCardProps = {
  dish: Dish;
  onAdd: (dish: Dish) => void;
  /** Favourites are a later feature: off by default. */
  showFavourite?: boolean;
  isFavourite?: boolean;
  onToggleFavourite?: (id: string) => void;
  /** Pass true for the first row so those images load eagerly. */
  priority?: boolean;
};

/**
 * Mobile first: below 640 px the card is a row (120 × 90 photo on the left),
 * from `sm` up it is the vertical grid card (277 px wide at 1280).
 */
export function DishCard({
  dish,
  onAdd,
  showFavourite = false,
  isFavourite = false,
  onToggleFavourite,
  priority,
}: DishCardProps) {
  const soldOut = !!dish.outOfStock;
  const discounted = dish.oldPriceCents !== undefined && !soldOut;

  return (
    <article className="flex h-full gap-3.5 rounded-[18px] border border-line bg-white p-2.5 shadow-card sm:flex-col sm:gap-0 sm:rounded-card sm:p-3">
      {/* Photo · 4:3 · radius 14 (12 on mobile) */}
      <div className="relative aspect-[4/3] w-[120px] flex-none self-start overflow-hidden rounded-xl bg-sand-100 sm:w-full sm:rounded-photo">
        {dish.photo ? (
          <Image
            src={dish.photo}
            alt={dish.name}
            fill
            priority={priority}
            sizes="(min-width: 1232px) 277px, (min-width: 640px) 45vw, 120px"
            className={`object-cover ${soldOut ? "grayscale" : ""}`}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 text-ink-500">
            <KoulouriMark className="size-10 sm:size-16" />
            <span className="sr-only text-[15px] font-semibold leading-5 sm:not-sr-only">Photo coming soon</span>
          </div>
        )}

        {soldOut && <div className="absolute inset-0 bg-cream-50/55" aria-hidden="true" />}

        {(discounted || soldOut) && (
          <span
            className={`absolute left-1.5 top-1.5 inline-flex h-6 items-center rounded-full px-2 text-[13px] font-extrabold text-white sm:left-3 sm:top-3 sm:h-8 sm:px-3 sm:text-[17px] ${
              soldOut ? "bg-ink-900" : "bg-clay-600"
            }`}
          >
            {soldOut ? "Out of stock" : discountLabel(dish.oldPriceCents!, dish.priceCents)}
          </span>
        )}

        {showFavourite && (
          <button
            type="button"
            aria-pressed={isFavourite}
            aria-label={isFavourite ? `Remove ${dish.name} from favourites` : `Add ${dish.name} to favourites`}
            onClick={() => onToggleFavourite?.(dish.id)}
            className={`absolute right-2.5 top-2.5 inline-flex size-11 items-center justify-center rounded-full bg-white shadow-float ${
              isFavourite ? "text-clay-600" : "text-ink-900"
            }`}
          >
            <HeartIcon filled={isFavourite} className="size-[22px]" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex min-w-0 flex-1 flex-col sm:px-0.5 sm:pb-0.5 sm:pt-3.5">
        <h3
          className={`text-lg font-extrabold leading-[22px] tracking-[-0.01em] sm:text-card-title ${
            soldOut ? "text-ink-700" : "text-ink-900"
          }`}
        >
          {dish.name}
        </h3>
        <p lang="el" className="text-sm font-medium leading-[18px] text-ink-500 sm:mt-0.5 sm:text-greek">
          {dish.greekName}
        </p>
        <p className="mt-1 truncate text-sm leading-5 text-ink-700 sm:mt-2.5 sm:text-body">{dish.description}</p>

        <p className="mt-1 flex items-center gap-1 text-sm leading-5 text-ink-700 sm:mt-2.5 sm:gap-1.5 sm:text-base sm:leading-[22px]">
          <StarIcon className="size-[15px] text-star-600 sm:size-[18px]" />
          <strong className="font-extrabold text-ink-900">{formatRating(dish.rating)}</strong>
          <span aria-hidden="true">·</span>
          <span>{dish.reviews} reviews</span>
        </p>

        <div className="mt-auto flex items-end justify-between gap-2.5 pt-2 sm:gap-3 sm:pt-4">
          <div className="flex min-w-0 flex-col sm:gap-0.5">
            {dish.priceOnRequest ? (
              <span className="text-base font-extrabold leading-6 sm:text-[19px]">Price on request</span>
            ) : (
              <span
                className={`whitespace-nowrap text-[22px] font-extrabold leading-[26px] tracking-[-0.01em] tabular-nums sm:text-price ${
                  soldOut ? "text-ink-500" : discounted ? "text-clay-600" : "text-ink-900"
                }`}
              >
                {formatPrice(dish.priceCents)}
              </span>
            )}
            <span className="flex flex-wrap gap-x-1.5 text-[13px] leading-[18px] text-ink-500 sm:gap-x-2 sm:text-base sm:leading-[22px]">
              {discounted && dish.oldPriceCents !== undefined && (
                <s className="font-semibold">
                  <span className="sr-only">was </span>
                  {formatPrice(dish.oldPriceCents)}
                </s>
              )}
              <span>{dish.portion}</span>
            </span>
          </div>

          <button
            type="button"
            disabled={soldOut}
            onClick={() => onAdd(dish)}
            aria-label={soldOut ? `${dish.name} is out of stock` : `Add ${dish.name} to cart`}
            className="inline-flex size-11 flex-none items-center justify-center gap-1.5 rounded-xl bg-sea-700 text-label-lg text-white hover:bg-sea-800 active:bg-sea-800 disabled:cursor-not-allowed disabled:bg-sand-150 disabled:text-ink-500 sm:h-12 sm:w-auto sm:rounded-control sm:pl-3.5 sm:pr-[18px]"
          >
            <PlusIcon className="size-5" />
            <span className="sr-only sm:not-sr-only">Add</span>
          </button>
        </div>
      </div>
    </article>
  );
}
