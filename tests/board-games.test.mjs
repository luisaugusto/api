import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPair, SignJWT } from "jose";
import { verifiedApp } from "../dist/lib/board-games/app-check.js";
import {
  catalogLookup,
  parseCatalogRequest,
} from "../dist/lib/board-games/catalog.js";
import handler from "../dist/api/board-games/index.js";

const makeRow = (id, name, kind = "game", yearPublished = null) => ({
  id: "aa136100-0b18-4441-a3ae-0e22fd7665" + id,
  name,
  kind,
  yearPublished,
  thumbnail: "/no-redistribution",
});

test("validates operation, arguments, UUID and normalized search", () => {
  assert.deepEqual(
    parseCatalogRequest({ operation: "search", query: "  Dune  " }),
    { operation: "search", query: "Dune" },
  );
  assert.equal(
    parseCatalogRequest({ operation: "search", query: "Du" }),
    undefined,
  );
  assert.equal(
    parseCatalogRequest({ operation: "search", query: "Dune\nDune" }),
    undefined,
  );
  assert.equal(
    parseCatalogRequest({ operation: "search", query: "a".repeat(81) }),
    undefined,
  );
  assert.equal(
    parseCatalogRequest({
      operation: "search",
      query: "Dune",
      url: "https://example.com",
    }),
    undefined,
  );
  assert.equal(
    parseCatalogRequest({ operation: "expansions", gameId: "../suggest" }),
    undefined,
  );
});

test("forwards a bounded BGDB lookup and keeps distinct Dune editions, without covers", async () => {
  const dune = makeRow("00", "Dune", "game", 2019);
  const items = [
    dune,
    { kind: "family", name: "Dune" },
    makeRow("01", "Ix", "expansion"),
    makeRow("02", "Dune", "game", 1979),
    dune,
    makeRow("03", "Dune", "game", 1984),
    makeRow("04", "Dune CCG"),
    makeRow("05", "Dune: Imperium"),
    makeRow("06", "Uprising"),
  ];
  const result = await catalogLookup(
    { operation: "search", query: "Dune" },
    "synthetic-token",
    async (url, init) => {
      assert.equal(
        url.toString(),
        "https://api.theboardgamedb.com/v1/suggest?q=Dune&limit=20",
      );
      assert.equal(init.headers.Authorization, "Bearer synthetic-token");
      assert.equal(init.redirect, "error");
      return Response.json({ data: items });
    },
  );
  assert.equal(result.provider, "bgdb");
  assert.deepEqual(
    result.data.map((g) => g.yearPublished),
    [2019, 1979, 1984, null, null],
  );
  assert.equal(
    result.data.some((g) => "thumbnail" in g),
    false,
  );
});

test("returns only explicitly related expansion rows and maps errors safely", async () => {
  const gameId = makeRow("10", "Base").id;
  const input = { operation: "expansions", gameId };
  const expansion = makeRow("11", "Expansion", "expansion");
  const result = await catalogLookup(input, "synthetic-token", async (url) => {
    assert.equal(url.pathname, "/v1/games/" + gameId);
    return Response.json({
      data: {
        kind: "game",
        relations: {
          expansions: [expansion, makeRow("12", "Other game")],
        },
      },
    });
  });
  assert.deepEqual(
    result.data.map((g) => g.id),
    [expansion.id],
  );
  await assert.rejects(
    catalogLookup(
      input,
      "synthetic-token",
      async () =>
        new Response("provider-only body", {
          status: 429,
          headers: { "retry-after": "12" },
        }),
    ),
    {
      status: 429,
      message: "rate_limited",
      provider: { retryAfter: 12, status: 429 },
    },
  );
  await assert.rejects(
    catalogLookup(
      input,
      "synthetic-token",
      async () => new Response("provider-only body", { status: 401 }),
    ),
    { status: 502, message: "upstream_http", provider: { status: 401 } },
  );
  await assert.rejects(
    catalogLookup(input, "synthetic-token", async () =>
      Response.json({ data: {} }),
    ),
    { status: 502, message: "upstream_response" },
  );
});

test("App Check requires a signed, unexpired token for the exact Ledger registration", async () => {
  const config = { project: "123456", app: "1:123456:ios:abcd" };
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const signatureKey = async () => publicKey;
  const token = async (options = {}) =>
    new SignJWT({})
      .setProtectedHeader({ alg: "RS256", typ: options.typ ?? "JWT" })
      .setIssuer(
        options.iss ?? "https://firebaseappcheck.googleapis.com/123456",
      )
      .setAudience(options.aud ?? "projects/123456")
      .setSubject(options.sub ?? config.app)
      .setExpirationTime(options.exp ?? "10m")
      .sign(options.sign ?? privateKey);
  assert.equal(await verifiedApp(await token(), config, signatureKey), true);
  for (const options of [
    { sub: "1:123456:ios:other" },
    { exp: 2 },
    { aud: "projects/other" },
    { iss: "https://firebaseappcheck.googleapis.com/other" },
    { typ: "other" },
    { sign: other.privateKey },
  ]) {
    assert.equal(
      await verifiedApp(await token(options), config, signatureKey),
      false,
    );
  }
});

test("HTTP entry point rejects missing setup or proof without any upstream fetch", async () => {
  const run = async (method) => {
    const headers = {};
    let status, body;
    await handler(
      { method, headers: {} },
      {
        setHeader: (key, value) => {
          headers[key] = value;
        },
        status: (value) => ({
          json: (payload) => {
            status = value;
            body = payload;
          },
        }),
      },
    );
    return { status, headers, body };
  };
  assert.equal((await run("GET")).status, 405);
  assert.equal((await run("POST")).status, 503);
  process.env.BGDB_API_KEY = "synthetic-token";
  process.env.LEDGER_FIREBASE_PROJECT_NUMBER = "123456";
  process.env.LEDGER_FIREBASE_APP_ID = "1:123456:ios:abcd";
  try {
    const result = await run("POST");
    assert.equal(result.status, 401);
    assert.equal(result.headers["Cache-Control"], "private, no-store");
  } finally {
    delete process.env.BGDB_API_KEY;
    delete process.env.LEDGER_FIREBASE_PROJECT_NUMBER;
    delete process.env.LEDGER_FIREBASE_APP_ID;
  }
});
