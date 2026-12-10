/** The discount's label, e.g. "−20%": how much less the price is than the old one, rounded. */
export function discountLabel(oldCents: number, newCents: number): string {
  const percent = Math.round(((oldCents - newCents) / newCents) * 100);
  return `−${percent}%`;
}
