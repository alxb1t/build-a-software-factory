/** The cart subtotal in cents from which delivery is free. */
export const FREE_DELIVERY_CENTS = 1500;

/** Whether free delivery is reached and, if not, the cents still missing and the percent reached. */
export type FreeDelivery = { reached: true } | { reached: false; missingCents: number; percent: number };

/** The distance from a subtotal in cents to free delivery; the percent is rounded down. */
export function freeDelivery(subtotalCents: number): FreeDelivery {
  if (subtotalCents >= FREE_DELIVERY_CENTS) return { reached: true };
  return {
    reached: false,
    missingCents: FREE_DELIVERY_CENTS - subtotalCents,
    percent: Math.floor((subtotalCents * 100) / FREE_DELIVERY_CENTS),
  };
}
