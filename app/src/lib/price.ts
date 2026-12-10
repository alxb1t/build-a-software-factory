/** Greek formatting: "2,50 €" with a non-breaking space. */
const euro = new Intl.NumberFormat("el-GR", { style: "currency", currency: "EUR" });

export const formatPrice = (cents: number) => euro.format(cents / 100);
