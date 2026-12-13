import { freeDelivery } from "@/lib/delivery";
import { formatPrice } from "@/lib/price";

export function FreeDeliveryNote({ subtotalCents }: { subtotalCents: number }) {
  const delivery = freeDelivery(subtotalCents);

  if (delivery.reached) {
    return <p className="text-sm text-ink-700 sm:text-[15px]">Free delivery</p>;
  }

  const { missingCents, percent } = delivery;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm text-ink-700 sm:text-[15px]">Add {formatPrice(missingCents)} more for free delivery</p>
      <div
        role="progressbar"
        aria-label="Progress to free delivery"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 rounded-full bg-sand-200"
      >
        <div className="h-full rounded-full bg-sea-700" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
