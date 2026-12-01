// HTTP layer: calls the YieldTerminal Pro data API with the user's own key, and VibeWright's public
// data center functions. No data is bundled in this package; everything comes from the live APIs.

export const VERSION = "0.4.0";
export const API_KEY_ENV = "YIELDTERMINAL_API_KEY";

export const YT_BASE_URL =
  process.env.YIELDTERMINAL_BASE_URL || "https://yieldterminalpro.com/api/apps/6a44fce3122251d9ebac82ed/functions";
export const VW_BASE_URL =
  process.env.VIBEWRIGHT_BASE_URL || "https://vibe-wright.com/api/apps/6aa29a276bf632c3165b3331/functions";

// Public pages only. Never a checkout link.
export const DEVELOPERS_URL = "https://yieldterminalpro.com/developers";
export const CREDITS_URL = "https://yieldterminalpro.com/developers#credits";
export const DATACENTER_URL = "https://vibe-wright.com/datacenters";

// No key: the data-sample function serves these five companies (company endpoint) plus a short slice of the
// latest results and outlook days. A free key (100 calls a day) unlocks the sandbox tickers' full history.
export const SAMPLE_TICKERS = Object.freeze(["NVDA", "WMT", "TJX", "HD", "TGT"]);
export const SANDBOX_TICKERS = Object.freeze(["AAPL", "MSFT", "NVDA", "AMZN", "GOOG", "META", "TSLA", "JPM", "WMT", "KO"]);

const MAX_TEXT = 90_000; // characters of JSON returned to the model per call
const TIMEOUT_MS = 30_000;
const USER_AGENT = `yieldterminal-mcp/${VERSION}`;

export function apiKey(env = process.env) {
  const k = env[API_KEY_ENV];
  return k && String(k).trim() ? String(k).trim() : null;
}

export const NO_KEY_HELP =
  `No API key is set, so only the free no-key sample works (company history for ${SAMPLE_TICKERS.join(", ")}, ` +
  `and the first rows of the latest results and outlook days). To unlock more, set ${API_KEY_ENV} in this ` +
  `server's environment: a free key (100 calls a day; full history for ${SANDBOX_TICKERS.join(", ")}) is at ` +
  `${DEVELOPERS_URL}; US$10 buys 1,000 calls for any ticker, no subscription: ${CREDITS_URL}.`;

function clip(text) {
  if (text.length <= MAX_TEXT) return text;
  return `${text.slice(0, MAX_TEXT)}\n... [truncated at ${MAX_TEXT} characters; narrow the request]`;
}

function ok(meta, body) {
  return { content: [{ type: "text", text: clip(JSON.stringify({ ...meta, data: body }, null, 1)) }] };
}

export function fail(message, extra = {}) {
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: message, ...extra }, null, 1) }] };
}

async function fetchJson(fetchImpl, url, init) {
  let res;
  try {
    res = await fetchImpl(url, {
      ...init,
      headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...(init && init.headers) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    return { network: String((err && err.message) || err) };
  }
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { res, body, text };
}

function header(res, name) {
  const v = res && res.headers && typeof res.headers.get === "function" ? res.headers.get(name) : null;
  return v == null ? undefined : v;
}

function errorText(body, text) {
  return (body && typeof body === "object" && body.error) || (text || "").trim().slice(0, 300) || "Request failed";
}

/** Turn a data-api error status into a message an agent can act on. Never echoes the key. */
export function explainError(status, body, text) {
  const msg = errorText(body, text);
  const code = body && typeof body === "object" ? body.code : undefined;
  switch (status) {
    case 402:
      return fail(
        `Out of API credits (${code || "payment required"}). US$10 buys 1,000 more calls, no subscription; ` +
          `enter the same key on the page to top it up: ${CREDITS_URL}`,
        { code: code || "payment_required", credits_remaining: 0, top_up_url: CREDITS_URL },
      );
    case 401:
      return fail(`The API key was refused: ${msg.replace(/\.$/, "")}. Check ${API_KEY_ENV}, or get a key at ${DEVELOPERS_URL}.`, { code: "auth" });
    case 403:
      return fail(
        `${msg} A free key covers the last 30 days plus the sandbox tickers (${SANDBOX_TICKERS.join(", ")}); ` +
          `any ticker and day: 1,000 calls for US$10 at ${CREDITS_URL}, or a plan at ${DEVELOPERS_URL}.`,
        { code: code || "forbidden" },
      );
    case 404:
      return fail(msg, { code: code || "not_found" });
    case 429:
      return fail(`${msg} (daily limit; resets at 00:00 UTC).`, { code: "rate_limited" });
    default:
      return fail(`${msg} (HTTP ${status})`, { code: code || `http_${status}` });
  }
}

/**
 * Call the YieldTerminal data API.
 * @param {string} endpoint data-api endpoint (results, company, outlook, insiders, stakes, 13f, capital, risk, events,
 *   events8k, shares, subsidiaries, customers)
 * @param {Record<string, string|number|undefined>} params query parameters
 * @param {{ sample?: (p: object) => Record<string,string>|null, fetchImpl?: typeof fetch, env?: object }} opts
 *   sample: maps the call to a no-key data-sample request, or returns null when no sample exists.
 */
export async function callYieldTerminal(endpoint, params, { sample, fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const key = apiKey(env);
  const clean = Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ""));

  if (!key) {
    const sp = sample ? sample(clean) : null;
    if (!sp) return fail(NO_KEY_HELP, { code: "no_key", free_key_url: DEVELOPERS_URL, top_up_url: CREDITS_URL });
    const url = `${YT_BASE_URL}/data-sample?${new URLSearchParams(sp)}`;
    const r = await fetchJson(fetchImpl, url, { method: "GET" });
    if (r.network) return fail(`Could not reach YieldTerminal Pro: ${r.network}`, { code: "network" });
    if (!r.res.ok) return explainError(r.res.status, r.body, r.text);
    return ok({ mode: "no-key sample", how_to_unlock: NO_KEY_HELP }, r.body);
  }

  const url = `${YT_BASE_URL}/data-api?${new URLSearchParams({ endpoint, ...clean })}`;
  const r = await fetchJson(fetchImpl, url, { method: "GET", headers: { "x-api-key": key } });
  if (r.network) return fail(`Could not reach YieldTerminal Pro: ${r.network}`, { code: "network" });
  if (!r.res.ok) return explainError(r.res.status, r.body, r.text);

  const meta = { mode: "api key" };
  const credits = header(r.res, "x-credits-remaining");
  if (credits !== undefined) {
    meta.credits_remaining = Number(credits);
    const exp = header(r.res, "x-credits-expire");
    if (exp) meta.credits_expire = exp;
    if (Number(credits) <= 50) meta.credits_note = `Running low. Top up 1,000 calls for US$10: ${CREDITS_URL}`;
  }
  const rl = header(r.res, "x-ratelimit-remaining");
  if (rl !== undefined) meta.daily_calls_remaining = Number(rl);
  return ok(meta, r.body);
}

/** Call a VibeWright public-records function (data center tracker). Free; no key. */
export async function callVibeWright(fn, args, { fetchImpl = globalThis.fetch } = {}) {
  const clean = Object.fromEntries(Object.entries(args || {}).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  const r = await fetchJson(fetchImpl, `${VW_BASE_URL}/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(clean),
  });
  if (r.network) return fail(`Could not reach VibeWright: ${r.network}`, { code: "network" });
  if (!r.res.ok) return fail(`${errorText(r.body, r.text)} (HTTP ${r.res.status})`, { code: `http_${r.res.status}` });
  return ok({ source: "VibeWright public-records data center tracker", full_tables: DATACENTER_URL }, r.body);
}

/** Freshness check: no key, no credit used. */
export async function dataStatus({ fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const r = await fetchJson(fetchImpl, `${YT_BASE_URL}/data-status`, { method: "GET" });
  const key = apiKey(env);
  const meta = {
    api_key_set: Boolean(key),
    key_env_var: API_KEY_ENV,
    what_works_now: key
      ? "All endpoints your key's plan covers. Credit-pack keys show credits_remaining on every call."
      : NO_KEY_HELP,
    free_key_url: DEVELOPERS_URL,
    top_up_url: CREDITS_URL,
    server_version: VERSION,
  };
  if (r.network) return fail(`Could not reach YieldTerminal Pro: ${r.network}`, meta);
  if (!r.res.ok) return fail(`${errorText(r.body, r.text)} (HTTP ${r.res.status})`, meta);
  return ok(meta, r.body);
}
