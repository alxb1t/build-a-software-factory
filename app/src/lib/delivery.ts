export const FREE_DELIVERY_CENTS = 1500;

export type FreeDelivery = { reached: true } | { reached: false; missingCents: number; percent: number };

export function freeDelivery(subtotalCents: number): FreeDelivery {
  if (subtotalCents >= FREE_DELIVERY_CENTS) return { reached: true };
  return {
    reached: false,
    missingCents: FREE_DELIVERY_CENTS - subtotalCents,
    percent: Math.floor((subtotalCents * 100) / FREE_DELIVERY_CENTS),
  };
}
