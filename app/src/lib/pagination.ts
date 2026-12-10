export const PAGE_SIZE = 12;

/** One page of `list`: the page number is clamped to the pages there are. */
export function paginate<T>(list: T[], page: number, size = PAGE_SIZE) {
  const pageCount = Math.floor(list.length / size) + 1;
  const current = Math.min(Math.max(1, page), pageCount);
  return { pageCount, current, items: list.slice((current - 1) * size, current * size) };
}
