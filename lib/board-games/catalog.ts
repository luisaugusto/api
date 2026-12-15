import { z } from "zod";

const id = z.string().uuid();
const query = z
  .string()
  .trim()
  .min(3)
  .max(80)
  .regex(/^[^\p{Cc}]+$/u);

const request = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("search"), query }),
  z.strictObject({ gameId: id, operation: z.literal("expansions") }),
]);

const row = z.object({
  id,
  kind: z.enum(["game", "expansion"]),
  name: z.string().trim().min(1).max(300),
  yearPublished: z.number().int().min(1).max(9999).nullish(),
});

const searchData = z.object({ data: z.array(z.unknown()) });
const expansionData = z.object({
  data: z.object({
    kind: z.literal("game"),
    relations: z.object({ expansions: z.array(z.unknown()) }),
  }),
});

type Input = z.infer<typeof request>;
type Row = z.infer<typeof row>;
type Fetch = typeof fetch;

export const parseCatalogRequest = (body: unknown): Input | undefined =>
  request.safeParse(body).data;

const baseURL = "https://api.theboardgamedb.com";

export class CatalogError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly provider: { retryAfter?: number; status?: number } = {},
  ) {
    super(code);
  }
}

const retryDelay = (value: string | null): number => {
  const delay = Number(value);
  return value && /^\d+$/u.test(value) && Number.isSafeInteger(delay)
    ? Math.min(Math.max(delay, 1), 7 * 24 * 60 * 60)
    : 60;
};

const upstreamError = (response: Response, input: Input): CatalogError => {
  if (response.status === 429) {
    return new CatalogError(429, "rate_limited", {
      retryAfter: retryDelay(response.headers.get("retry-after")),
      status: response.status,
    });
  }
  if (response.status === 404 && input.operation === "expansions") {
    return new CatalogError(404, "game_not_found", { status: response.status });
  }
  return new CatalogError(502, "upstream_http", { status: response.status });
};

const uniqueRows = (
  rows: unknown[],
  kind: Row["kind"],
  limit: number,
): Row[] => {
  const unique = new Map<string, Row>();
  for (const value of rows) {
    const parsed = row.safeParse(value);
    if (parsed.data?.kind === kind && !unique.has(parsed.data.id)) {
      unique.set(parsed.data.id, parsed.data);
    }
    if (unique.size === limit) break;
  }
  return [...unique.values()];
};

const rowsFrom = (payload: unknown, input: Input): Row[] =>
  input.operation === "search"
    ? uniqueRows(searchData.parse(payload).data, "game", 5)
    : uniqueRows(
        expansionData.parse(payload).data.relations.expansions,
        "expansion",
        100,
      );

export const catalogLookup = async (
  input: Input,
  key: string,
  fetcher: Fetch = fetch,
): Promise<{ data: Row[]; provider: "bgdb" }> => {
  const url =
    input.operation === "search"
      ? new URL("/v1/suggest", baseURL)
      : new URL(`/v1/games/${input.gameId}`, baseURL);
  if (input.operation === "search") {
    url.searchParams.set("q", input.query);
    url.searchParams.set("limit", "20");
  }
  let response: Response;
  try {
    response = await fetcher(url, {
      cache: "no-store",
      headers: { Accept: "application/json", Authorization: `Bearer ${key}` },
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    throw new CatalogError(
      timeout ? 504 : 502,
      timeout ? "upstream_timeout" : "upstream_transport",
    );
  }
  if (!response.ok) throw upstreamError(response, input);
  try {
    return { data: rowsFrom(await response.json(), input), provider: "bgdb" };
  } catch {
    throw new CatalogError(502, "upstream_response", {
      status: response.status,
    });
  }
};
