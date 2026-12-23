import {
  type AppCheckConfig,
  verifiedApp,
} from "../../lib/board-games/app-check.js";
import {
  CatalogError,
  catalogLookup,
  parseCatalogRequest,
} from "../../lib/board-games/catalog.js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { cachedCatalogLookup } from "../../lib/board-games/cache.js";
import { reportCacheMetric } from "../../lib/board-games/cache-metrics.js";

const config = (): (AppCheckConfig & { key: string }) | undefined => {
  const key = process.env.BGDB_API_KEY?.trim();
  const project = process.env.LEDGER_FIREBASE_PROJECT_NUMBER?.trim();
  const app = process.env.LEDGER_FIREBASE_APP_ID?.trim();
  const previewApp = process.env.LEDGER_PREVIEW_FIREBASE_APP_ID?.trim();
  const appId = /^1:(?<project>\d+):ios:[0-9a-fA-F]+$/u;
  if (
    !key ||
    !project ||
    !/^\d+$/u.test(project) ||
    !app ||
    appId.exec(app)?.groups?.project !== project ||
    (previewApp &&
      (previewApp === app ||
        appId.exec(previewApp)?.groups?.project !== project))
  ) {
    return undefined;
  }
  return { apps: previewApp ? [app, previewApp] : [app], key, project };
};

const auth = async (
  req: VercelRequest,
  settings: AppCheckConfig,
): Promise<boolean> => {
  const token = req.headers["x-firebase-appcheck"];
  return (
    typeof token === "string" &&
    token.length <= 4096 &&
    (await verifiedApp(token, settings))
  );
};

const outcome = (
  operation: string,
  code: string,
  upstreamStatus?: number,
): void => {
  // One record per attempted provider lookup, with no request payload or identifiers.
  // eslint-disable-next-line no-console
  console.info(
    JSON.stringify({
      code,
      event: "board_game_provider_request",
      operation,
      provider: "bgdb",
      upstreamStatus,
    }),
  );
};

const respond = (res: VercelResponse, status: number, code: string): void => {
  res.status(status).json({ error: { code } });
};

const lookup = async (
  res: VercelResponse,
  body: NonNullable<ReturnType<typeof parseCatalogRequest>>,
  key: string,
): Promise<void> => {
  try {
    const result = await cachedCatalogLookup(body, key, {
      load: async () => {
        const providerResult = await catalogLookup(body, key);
        outcome(body.operation, "ok");
        return providerResult;
      },
      report: (code) => {
        reportCacheMetric({ operation: body.operation, outcome: code });
        // eslint-disable-next-line no-console
        console.info(
          JSON.stringify({
            code,
            event: "board_game_catalog_cache",
            operation: body.operation,
          }),
        );
      },
    });
    res.status(200).json(result);
  } catch (error) {
    if (!(error instanceof CatalogError)) throw error;
    outcome(body.operation, error.code, error.provider.status);
    if (error.provider.retryAfter)
      res.setHeader("Retry-After", error.provider.retryAfter.toString());
    respond(res, error.status, error.code);
  }
};

const localHandler = async (
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    respond(res, 405, "method_not_allowed");
    return;
  }
  const settings = config();
  if (!settings) {
    respond(res, 503, "catalog_not_configured");
    return;
  }
  if (!(await auth(req, settings))) {
    respond(res, 401, "app_not_verified");
    return;
  }
  const body =
    req.headers["content-type"]?.split(";")[0] === "application/json"
      ? parseCatalogRequest(req.body)
      : undefined;
  if (!body) {
    respond(res, 400, "invalid_request");
    return;
  }
  await lookup(res, body, settings.key);
};

// Keep installed versions on their original URL. The destination verifies App
// Check identities and owns validation, caching and provider calls.
const destination = "https://tabletopledger.com/api/board-games";

const requestBody = (req: VercelRequest): string | undefined => {
  // Vercel parses JSON bodies before invoking this handler.
  const contentType = req.headers["content-type"];
  return typeof contentType === "string" &&
    contentType.split(";")[0] === "application/json"
    ? JSON.stringify(req.body)
    : undefined;
};

const forward = async (
  req: VercelRequest,
  res: VercelResponse,
  { token, body }: { token: string; body: string | undefined },
): Promise<void> => {
  const signal = AbortSignal.timeout(7500);
  try {
    const headers = new Headers({ "X-Firebase-AppCheck": token });
    const contentType = req.headers["content-type"];
    if (typeof contentType === "string")
      headers.set("Content-Type", contentType);
    const result = await fetch(destination, {
      ...(body === undefined ? {} : { body }),
      cache: "no-store",
      headers,
      method: "POST",
      // Do not forward an App Check credential to another host.
      redirect: "error",
      signal,
    });
    // Do not expose platform HTML errors or redirect pages to app clients.
    if (!result.headers.get("content-type")?.startsWith("application/json")) {
      await result.body?.cancel();
      respond(res, 502, "upstream_response");
      return;
    }
    const payload: unknown = await result.json();
    const retryAfter = result.headers.get("retry-after");
    if (retryAfter !== null) res.setHeader("Retry-After", retryAfter);
    res.status(result.status).json(payload);
  } catch {
    // Never retry automatically. The upstream may already have used quota.
    // Never log the request, token, response or raw exception.
    if (signal.aborted) respond(res, 504, "upstream_timeout");
    else respond(res, 502, "upstream_transport");
  }
};

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  // Explicit rollback only, never an automatic retry.
  if (process.env.LEDGER_CATALOG_LOCAL_ROLLBACK === "true") {
    await localHandler(req, res);
    return;
  }

  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    respond(res, 405, "method_not_allowed");
    return;
  }
  const token = req.headers["x-firebase-appcheck"];
  if (typeof token !== "string" || !token || token.length > 4096) {
    respond(res, 401, "app_not_verified");
    return;
  }
  let body: string | undefined;
  try {
    body = requestBody(req);
  } catch {
    respond(res, 400, "invalid_request");
    return;
  }
  await forward(req, res, { body, token });
}
