import { menuPage } from "@/lib/menu";

/** GET /api/dishes?q=&sort=&page= : one page of the menu as JSON. */
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") ?? "1");
  return Response.json(
    menuPage({
      q: params.get("q") ?? "",
      sort: params.get("sort") ?? undefined,
      page: Number.isInteger(page) ? page : 1,
    }),
  );
}
