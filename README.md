# Notion API Hub on Vercel

This project provides serverless endpoints for various Notion integrations:

## Calendar API
- `/api/calendar` — Reads a Notion database and returns a subscribable **.ics** calendar feed (uses `ical-generator`).

## Content Generation APIs
- `/api/spanish-tips` — Generates Spanish language learning tips using OpenAI and saves them to a Notion database.
- `/api/recipes` — Generates detailed cooking recipes with AI-generated images and saves them to a Notion database.

## Quick start

1. **Create a Notion internal integration** and copy its secret.
2. **Share** your target Notion database(s) with that integration.
3. **Set environment variables** in Vercel Project Settings (or in `.env` for local development):
   - `NOTION_TOKEN` — Required for all endpoints
   - `OPENAI_API_KEY` — Required for `/api/spanish-tips` and `/api/recipes`
4. Deploy:
   ```bash
   npm i
   vercel
   vercel --prod
   ```
5. Calendar subscribe (Apple Calendar / Google Calendar):
   ```
   https://<your-app>.vercel.app/api/calendar?db=<DATABASE_ID>
   ```
   You can create a pretty URL `/calendar.ics?db=...` thanks to `vercel.json`.

## Development checks

Install the locked dependencies with `npm ci`, then run `npm run lint` for ESLint,
Prettier, and TypeScript type checking.

The `tsc` executable uses the native TypeScript 7 compiler, installed under the
`@typescript/native` npm alias. The `typescript` dependency aliases
`@typescript/typescript6` so typescript-eslint can continue using the supported
TypeScript 6 JavaScript API. This follows Microsoft's
[side-by-side setup](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0);
typescript-eslint does not yet support the TypeScript 7 API directly. Keep both
aliases until that support is stable. `npx tsc --version` should report 7.0.2,
while `npx tsc6 --version` reports 6.0.3 with the current lockfile. CI also checks
that `tsc` resolves to version 7, so a dependency change cannot silently switch
type checking back to TypeScript 6.

### Library imports

Use `@lib/...` for imports into `lib`, including imports between library modules:

```ts
import { setResponse } from "@lib/shared/utils.js";
```

The TypeScript `paths` mapping resolves `@lib/*` to `lib/*`. Each directory under
`lib` is also a private npm workspace (for example, `@lib/shared`), so `npm ci`
creates the package links that Node and Vercel need at runtime. Keep the `.js`
extensions for ESM imports, and run dependency installation from the repository
root. When adding a new top-level library directory, give it a matching private
workspace `package.json` and refresh `package-lock.json` with `npm install`.

TypeScript does not rewrite these aliases during emit. Deployment uses Vercel's
Node builder, which includes the workspace links and compiled library modules;
plain `tsc` output in `dist` needs equivalent installed package links to run.

## Content Generation APIs

### Spanish Tips (`/api/spanish-tips`)

Generates Spanish language learning tips using OpenAI and creates structured pages in your Notion database.

**Required Query Parameters:**
- `db` — Notion database ID (e.g., `22028e1a435d807cb1a3fca3e2675d1f`)
- `prompt` — Your Spanish tip request (e.g., "What are different ways to greet someone in the evening?")

**Example:**
```
GET /api/spanish-tips?db=22028e1a435d807cb1a3fca3e2675d1f&prompt=What%20are%20different%20ways%20to%20greet%20someone%20in%20the%20evening%3F
```

**Response:**
```json
{
  "message": "Spanish tip created successfully",
  "title": "Evening Greetings in Spanish"
}
```

**Required Notion Database Properties:**
- `Name` (title) — The tip title
- `Category` (select) — One of: Core Grammar & Verb Use, Vocabulary & Word Use, Conversation & Usage, Pronunciation & Listening, Cultural / Regional Variation
- `Subcategory` (select) — Various subcategories like Verb Conjugation, Vocabulary, Idiomatic Expressions, etc.
- `CEFR Level` (select) — A1 through C2 proficiency levels
- `Last Reviewed` (date) — Automatically set to the current date

**Generated Content:**
- Practice link to ChatGPT
- Detailed explanation in markdown
- Example sentences/phrases
- Practice prompts

### Recipes (`/api/recipes`)

Generates detailed cooking recipes with AI-generated food photography and comprehensive nutritional information.

**Required Query Parameters:**
- `db` — Notion database ID for recipes
- `prompt` — Your recipe request (e.g., "Give me a recipe for chicken tacos")

**Example:**
```
GET /api/recipes?db=YOUR_RECIPE_DB_ID&prompt=Give%20me%20a%20recipe%20for%20chicken%20tacos
```

**Response:**
```json
{
  "message": "Recipe created successfully",
  "title": "Authentic Chicken Tacos"
}
```

**Required Notion Database Properties:**
- `Name` (title) — Recipe name
- `Description` (rich_text) — Recipe description
- `Country of Origin` (select) — Origin country/region
- `Difficulty` (select) — Easy, Medium, or Hard
- `Prep Time (min)` (number) — Preparation time
- `Cook Time (min)` (number) — Cooking time
- `Serving Size` (rich_text) — Number of servings
- `Ingredients` (rich_text) — Formatted ingredient list
- `Meal Type` (multi_select) — Breakfast, Lunch, Dinner, Snack, Dessert
- `Diet` (multi_select) — Diet types (Keto, Vegan, Vegetarian, etc.)
- `Allergies` (multi_select) — Common allergens
- `Protein Type` (multi_select) — None, Chicken, Beef, Pork, Tofu, Fish, Seafood, Other
- `Calories (cal)` (number) — Total calories
- `Protein (g)` (number) — Protein in grams
- `Carbs (g)` (number) — Carbohydrates in grams
- `Fat (g)` (number) — Fat in grams
- `Fiber (g)` (number) — Fiber in grams
- `Nutrition Facts` (rich_text) — Additional nutrition information

**Generated Content:**
- AI-generated food photography (set as page cover)
- Step-by-step preparation instructions
- Step-by-step cooking instructions
- Complete nutritional breakdown

### Environment Variables

In addition to `NOTION_TOKEN`, the content generation APIs require:
- `OPENAI_API_KEY` — Your OpenAI API key for GPT and image generation

## Calendar Configuration

## Notion property names (defaults & overrides)

The endpoints try to work with sensible defaults, but you can override via query params.

Expected fields in your Notion database:
- **Event name** (title) → default: first Title property found or `nameProp` param
- **Start date** (date) → default: property named `Start` or via `startProp`
- **End date** (date) → default: property named `End` or via `endProp` (fallback to Start.end)
- **All Day** (checkbox) → default: property named `AllDay` or `allDayProp` param
- **Location name** (rich_text/text) → default: `Location` or `locationProp`
- **URL** (url) → default: `URL` or `urlProp`

Examples:
- `GET /api/calendar?db=xxxxx&startProp=Begin&endProp=Finish`

## Alarms

- Timed events: a `VALARM` 1 hour before start.
- All-day events: a `VALARM` 1 day before (00:00 of the event’s day minus 1 day).

## Security
- Anyone with the URL can view the ICS/API responses. For private use, add a `key=...` query param check in the API handlers and pass it in your URLs.

## Tabletop Ledger board game catalog

`POST /api/board-games` accepts JSON and requires an `X-Firebase-AppCheck`
token issued for the configured production or Preview iOS registration. It does
not accept a shared client secret, and other apps in the Firebase project are
not allowed. Both builds use the same endpoint and share the upstream quota.

- Search: `{"operation":"search","query":"Dune"}` returns up to five games in
  provider order. Keep the stable UUID, display the year when present, and
  distinguish different catalog IDs with the same title.
- Expansions: `{"operation":"expansions","gameId":"<BGDB UUID>"}` returns direct
  expansions from the game's BGDB record. Do not call while typing.
- Success: `{"provider":"bgdb","data":[{"id":"...","name":"Dune","kind":"game","yearPublished":2019}]}`.
  Year can be null or absent. Cover art is not returned. Show linked
  [BGDB attribution](https://theboardgamedb.com/api-terms) where results are shown.
- Errors: `{"error":{"code":"..."}}`. Respect the `Retry-After` seconds on
  `429 rate_limited`; a lookup failure should never block manual logging.
  `401 app_not_verified` means App Check failed; `503 catalog_not_configured`
  means this deployment isn't enabled. Other upstream failures map to sanitized 502/504.

This is now the compatibility URL for already-installed Ledger versions. It
forwards authenticated JSON POST requests server-side to
`https://tabletopledger.com/api/board-games` without a client redirect, cookies,
or arbitrary headers. The destination verifies App Check and owns all provider
calls, caching and diagnostics. Status, JSON payload and Retry-After are relayed;
responses remain private and no-store. Do not merge/deploy this change until the
new production endpoint is configured and both production and Preview signed
app identities have been verified there. Then verify both the old and new
URLs with an installed app, including 401 and 429 behavior in controlled tests.

For rollback, restore the prior Vercel production deployment or set
`LEDGER_CATALOG_LOCAL_ROLLBACK=true` in this project and redeploy, keeping the
existing local provider variables below until migration acceptance. This
switch is explicit: do not automatically retry a failed forwarded request.
The old route must remain live while installed builds still reference it.

For the retained local rollback handler, keep these on the `api` project's **Production** environment until migration acceptance. Register both Apple apps in the **same Firebase
project**. No separate Vercel Preview deployment is required.

- `BGDB_API_KEY`: mark **Sensitive**, server only. Confirm the plan covers the
  app's use before enabling. A free token does not grant commercial rights.
- `LEDGER_FIREBASE_PROJECT_NUMBER`: numeric project number.
- `LEDGER_FIREBASE_APP_ID`: the Firebase iOS App ID for `app.luis.GameJournal`,
  not its Apple bundle ID.
- `LEDGER_PREVIEW_FIREBASE_APP_ID`: optional, distinct Firebase iOS App ID for
  `app.luis.GameJournal.preview`. Leave it unset for production-only access.
  A duplicate, malformed, or different-project ID fails configuration closed.

Enable [Firebase App Check with Apple App Attest](https://firebase.google.com/docs/app-check/ios/app-attest-provider)
for Ledger, and [attach short-lived tokens](https://firebase.google.com/docs/app-check/ios/custom-resource)
to requests from the iOS app. No user sign-in is needed. This verifies the
registered app, not the person; a stolen token can be replayed until it
expires. Before a wider rollout, add a route-specific abuse limit and monitor
the shared provider quota. For opt-in local Simulator development, keep any
Firebase debug token private and register it only on the Preview app. The API
still requires a valid App Check token. Do not register a debug token on the
production app or ship debug credentials with any build.

After App Check, the API uses [Vercel Runtime Cache](https://vercel.com/docs/caching/runtime-cache)
to share successful, non-empty results across callers in the same region.
Searches expire after 24 hours; expansion lists expire after 7 days. Keys
are scoped to the operation and derived using a keyed hash, not raw search
text. Keys preserve the case and Unicode of the trimmed query sent upstream.
Writes run in the background without holding up the response. The cache is demand-driven, not a catalog mirror. No cache service setup
is needed. Cache failures fall back to BGDB; errors (including 429) and empty
results are not stored. Responses remain private and non-cacheable by clients
or CDNs via HTTP. Vercel logs `board_game_catalog_cache` with the operation
and hit, miss, or cache-error status, without keys or query text.

Ledger iOS user analytics remains consent-gated. Independently, an operator
can opt in to backend-only cache operations telemetry. Set
`LEDGER_CACHE_POSTHOG_PROJECT_TOKEN` in Vercel **Production**
and redeploy to send those operational outcomes to the US PostHog project.
Use a project ingestion token (`phc_…`), never a personal API key. Leave it
unset to disable delivery. Events use a static service identity with person
profiles and GeoIP disabled. No user/device identifiers, raw queries, or IP headers
are forwarded. Delivery is best effort, outside the response path with a
one-second timeout, so Vercel logs remain the source for exact counts.
In PostHog, count `board_game_catalog_cache` grouped by `outcome` and
`operation`. For hit rate, use hit / (hit + miss + read_error); a separate
write_error can occur after a miss and is not another lookup.

Vercel logs one `board_game_provider_request` per provider call, by operation
and outcome. An upstream 429 rate is 429 outcomes divided by all provider
attempts. Authentication rejections, invalid input, cache hits and
client cooldowns do not count toward that denominator. The route never logs
search text, IDs, tokens or raw provider responses.

Run `npm run test:board-games` for the route, parser, upstream and App Check tests.

## Automated Claude code review

The pull-request workflow uses Anthropic's official Claude Code action and
`code-review@claude-code-plugins` plugin, matching Tabletop Ledger iOS.
Reviews use a Claude subscription OAuth token and the installed Claude GitHub
App for inline findings or a review summary under the Claude bot identity.
The official plugin chooses its own review models and may skip drafts,
trivial/automated PRs or a PR it has already reviewed.

One-time setup (before merging):

- Follow [Claude Code Action setup](https://github.com/anthropics/claude-code-action/blob/main/docs/setup.md)
  to authorize a subscription token. Store it as the repository Actions secret
  `CLAUDE_CODE_OAUTH_TOKEN`.
- Set the same secret name under **Dependabot secrets** to allow review of
  eligible dependency PRs. Dependabot's own secret store is separate from
  Actions. Do not commit a credential or place it in a Vercel environment.
- The Claude GitHub App is already installed for this repository. Its
  short-lived repository-scoped token publishes review comments; the workflow's
  GitHub token only needs read access and OIDC.
- The separate, interactive `@claude` workflow still uses
  `ANTHROPIC_API_KEY`; its credential and behavior are unchanged.

Review runs on opened, updated, reopened, and ready-for-review PRs. Drafts,
forks and arbitrary bot authors are excluded. The review checks out the base
revision, and does not install or test PR-provided code in the credentialed
review job. Regular lint, tests and deployment checks remain separate and
unchanged. After merging, verify a review on a normal eligible PR and confirm
its findings or summary appear under Claude's identity. A plugin-skipped PR
does not prove that the OAuth setup is working.
