import { type CatalogInput, catalogRow } from "./catalog.js";
import { type RuntimeCache, getCache } from "@vercel/functions";
import { createHmac } from "node:crypto";
import { z } from "zod";

const resultSchema = z.object({
  data: z.array(catalogRow).min(1).max(100),
  provider: z.literal("bgdb"),
});

type Result = Awaited<ReturnType<typeof import("./catalog.js").catalogLookup>>;
type Store = Pick<RuntimeCache, "get" | "set">;

const keyFor = (input: CatalogInput, secret: string): string => {
  const value =
    input.operation === "search"
      ? input.query.trim().normalize("NFC").toLowerCase()
      : input.gameId.toLowerCase();
  const digest = createHmac("sha256", secret).update(value).digest("hex");
  return `ledger-bgdb-v1:${input.operation}:${digest}`;
};

const withDeadline = async <T>(operation: () => Promise<T>): Promise<T> => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error("cache timeout")), 250);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
};

export const cachedCatalogLookup = async (
  input: CatalogInput,
  secret: string,
  {
    load,
    report,
    store = getCache,
  }: {
    load: () => Promise<Result>;
    report: (code: "hit" | "miss" | "read_error" | "write_error") => void;
    store?: () => Store;
  },
): Promise<Result> => {
  const key = keyFor(input, secret);
  let cache: Store | undefined;
  try {
    const selected = store();
    cache = selected;
    const result = resultSchema.safeParse(
      await withDeadline(() => selected.get(key)),
    );
    if (
      result.success &&
      result.data.data.length <= (input.operation === "search" ? 5 : 100) &&
      result.data.data.every(
        (row) =>
          row.kind === (input.operation === "search" ? "game" : "expansion"),
      )
    ) {
      report("hit");
      return result.data;
    }
    report("miss");
  } catch {
    report("read_error");
  }

  // No prefetching, empty-result cache, or cache writes for failed requests.
  const result = await load();
  const selected = cache;
  if (selected && result.data.length > 0) {
    try {
      const ttl = input.operation === "search" ? 30 * 60 : 12 * 60 * 60;
      await withDeadline(() => selected.set(key, result, { name: "", ttl }));
    } catch {
      report("write_error");
    }
  }
  return result;
};
