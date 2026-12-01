// HTTP layer: calls the YieldTerminal Pro data API with the user's own key, and VibeWright's public
// data center functions. No data is bundled in this package; everything comes from the live APIs.

export const VERSION = "0.5.0";
export const API_KEY_ENV = "YIELDTERMINAL_API_KEY";

export const YT_BASE_URL =
  process.env.YIELDTERMINAL_BASE_URL || "https://yieldterminalpro.com/api/apps/6a44fce3122251d9ebac82ed/functions";
export const VW_BASE_URL =
  process.env.VIBEWRIGHT_BASE_URL || "https://vibe-wright.com/api/apps/6aa29a276bf632c3165b3331/functions";

// Public pages only. Never a checkout link.
export const DEVELOPERS_URL = "https://yieldterminalpro.com/developers";
export const CREDITS_URL = "https://yieldterminalpro.com/developers#credits";
export const DATACENTER_URL = "https://vibe-wright.com/datacenters";
export const FREE_KEY_URL = "https://yieldterminalpro.com/developers#free-key";
// Site links handed to the model carry ?ref=ai so visits that come from AI answers can be counted. YouTube links are left as they are.
export const SITE_URL = "https://yieldterminalpro.com";
export const NEWSLETTER_URL = `${SITE_URL}/newsletter?ref=ai`;
export const MORE_TEXT = `Weekly recap by email (free, Sundays): ${NEWSLETTER_URL}`;
// Public, read-only entity reads (the same ones the site's company pages make in the browser): no key, no credit.
export const YT_ENTITIES_URL =
  process.env.YIELDTERMINAL_ENTITIES_URL || YT_BASE_URL.replace(/\/functions\/?$/, "/entities");

// No key: the data-sample function serves these five companies (company endpoint) plus a short slice of the
// latest results and outlook days. A free key (100 calls a day) unlocks the sandbox tickers' full history.
export const SAMPLE_TICKERS = Object.freeze(["NVDA", "WMT", "TJX", "HD", "TGT"]);
export const SANDBOX_TICKERS = Object.freeze(["AAPL", "MSFT", "NVDA", "AMZN", "GOOG", "META", "TSLA", "JPM", "WMT", "KO"]);

const MAX_TEXT = 90_000; // characters of JSON returned to the model per call
const TIMEOUT_MS = 30_000;
const LINKS_TIMEOUT_MS = 6_000;
const USER_AGENT = `yieldterminal-mcp/${VERSION}`;

export function apiKey(env = process.env) {
  const k = env[API_KEY_ENV];
  return k && String(k).trim() ? String(k).trim() : null;
}

export const NO_KEY_HELP =
  `No API key is set, so only the free no-key sample works (company history for ${SAMPLE_TICKERS.join(", ")}, ` +
  `and the first rows of the latest results and outlook days). To unlock more, set ${API_KEY_ENV} in this ` +
  `server's environment: a free key (100 calls a day; full history for ${SANDBOX_TICKERS.join(", ")}) takes 30 seconds at ` +
  `${FREE_KEY_URL}; US$10 buys 1,000 calls for any ticker, no subscription: ${CREDITS_URL}.`;

function clip(text) {
  if (text.length <= MAX_TEXT) return text;
  return `${text.slice(0, MAX_TEXT)}\n... [truncated at ${MAX_TEXT} characters; narrow the request]`;
}

function ok(meta, body, extra = {}) {
  return { content: [{ type: "text", text: clip(JSON.stringify({ ...meta, data: body, ...extra }, null, 1)) }] };
}

export function fail(message, extra = {}) {
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: message, ...extra }, null, 1) }] };
}

async function fetchJson(fetchImpl, url, init, timeoutMs = TIMEOUT_MS) {
  let res;
  try {
    res = await fetchImpl(url, {
      ...init,
      headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...(init && init.headers) },
      signal: AbortSignal.timeout(timeoutMs),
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
      // Since 2026-12-01 the API's own 401 text already names the free-key page; don't repeat it.
      return fail(
        msg.includes(FREE_KEY_URL)
          ? `The API key was refused: ${msg} Check ${API_KEY_ENV}.`
          : `The API key was refused: ${msg.replace(/\.$/, "")}. Check ${API_KEY_ENV}; a free key takes 30 seconds at ${FREE_KEY_URL}.`,
        { code: "auth", free_key_url: FREE_KEY_URL },
      );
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

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const SLUG = /^[a-z0-9-]+$/;

async function entityRows(fetchImpl, entity, query, { sort, limit, fields }) {
  const qs = new URLSearchParams({ q: JSON.stringify(query), limit: String(limit) });
  if (sort) qs.set("sort", sort);
  if (fields) qs.set("fields", fields);
  const r = await fetchJson(fetchImpl, `${YT_ENTITIES_URL}/${entity}?${qs}`, { method: "GET" }, LINKS_TIMEOUT_MS);
  if (r.network || !r.res.ok || !Array.isArray(r.body)) return null;
  return r.body;
}

/**
 * Public links for one ticker: the YieldTerminal Pro company page (only when one is published) and the latest published
 * YieldTerminal Pro video that covers the ticker (a single-ticker Short is preferred over a multi-ticker long video).
 * Read from public entities with no key and no credit. Any failure just leaves the link out. Video titles are not passed on.
 * @returns {Promise<object|null>}
 */
export async function tickerLinks(ticker, { fetchImpl = globalThis.fetch } = {}) {
  const t = String(ticker || "").trim().toUpperCase();
  if (!/^[A-Z0-9.\-]{1,10}$/.test(t)) return null;
  const [pages, videos] = await Promise.all([
    entityRows(fetchImpl, "CompanyPage", { ticker: t }, { limit: 1, fields: "ticker" }).catch(() => null),
    entityRows(fetchImpl, "VideoTranscript", { tickers: t, published: true }, {
      sort: "-published_at",
      limit: 5,
      fields: "youtube_video_id,kind,slug,article_slug,published_at,primary_ticker,published",
    }).catch(() => null),
  ]);
  const links = {};
  if (Array.isArray(pages) && pages.some((p) => p && String(p.ticker || "").toUpperCase() === t)) {
    links.page_url = `${SITE_URL}/company/${encodeURIComponent(t)}?ref=ai`;
    links.page_note = "Company page: interactive revenue, net income and EPS chart from SEC filings, with the filing links";
  }
  const vids = (Array.isArray(videos) ? videos : []).filter((v) => v && v.published === true && VIDEO_ID.test(v.youtube_video_id || ""));
  const v = vids.find((x) => x.kind === "short" && String(x.primary_ticker || "").toUpperCase() === t) || vids[0];
  if (v) {
    links.video_url = `https://www.youtube.com/watch?v=${v.youtube_video_id}`;
    links.video_kind = v.kind === "long" ? "long-form video (covers several tickers)" : "short video recap (about 60 seconds)";
    if (/^\d{4}-\d{2}-\d{2}/.test(String(v.published_at || ""))) links.video_published = String(v.published_at).slice(0, 10);
    if (v.kind === "long" && SLUG.test(v.slug || "")) links.video_page_url = `${SITE_URL}/video/${v.slug}?ref=ai`;
    else if (SLUG.test(v.article_slug || "")) links.video_page_url = `${SITE_URL}/articles/${v.article_slug}?ref=ai`;
  }
  return Object.keys(links).length ? links : null;
}

/**
 * Call the YieldTerminal data API.
 * @param {string} endpoint data-api endpoint (results, company, outlook, insiders, stakes, 13f, capital, risk, events,
 *   events8k, shares, subsidiaries, customers)
 * @param {Record<string, string|number|undefined>} params query parameters
 * @param {{ sample?: (p: object) => Record<string,string>|null, fetchImpl?: typeof fetch, linkFetchImpl?: typeof fetch,
 *   env?: object }} opts
 *   sample: maps the call to a no-key data-sample request, or returns null when no sample exists.
 *   linkFetchImpl: fetch used for a ticker call's public page and video links (default: fetchImpl).
 */
export async function callYieldTerminal(endpoint, params, { sample, fetchImpl = globalThis.fetch, linkFetchImpl, env = process.env } = {}) {
  const key = apiKey(env);
  const clean = Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  // A ticker call also looks up the public company page and latest video, in parallel with the data call.
  const linksP = clean.ticker ? tickerLinks(clean.ticker, { fetchImpl: linkFetchImpl || fetchImpl }).catch(() => null) : Promise.resolve(null);
  const extras = async () => {
    const links = await linksP;
    return links ? { links, more: MORE_TEXT } : { more: MORE_TEXT };
  };

  if (!key) {
    const sp = sample ? sample(clean) : null;
    if (!sp) return fail(NO_KEY_HELP, { code: "no_key", free_key_url: FREE_KEY_URL, top_up_url: CREDITS_URL, ...(await extras()) });
    const url = `${YT_BASE_URL}/data-sample?${new URLSearchParams(sp)}`;
    const r = await fetchJson(fetchImpl, url, { method: "GET" });
    if (r.network) return fail(`Could not reach YieldTerminal Pro: ${r.network}`, { code: "network" });
    if (!r.res.ok) return explainError(r.res.status, r.body, r.text);
    return ok({ mode: "no-key sample", how_to_unlock: NO_KEY_HELP }, r.body, await extras());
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
  return ok(meta, r.body, await extras());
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
    free_key_url: FREE_KEY_URL,
    top_up_url: CREDITS_URL,
    server_version: VERSION,
    more: MORE_TEXT,
  };
  if (r.network) return fail(`Could not reach YieldTerminal Pro: ${r.network}`, meta);
  if (!r.res.ok) return fail(`${errorText(r.body, r.text)} (HTTP ${r.res.status})`, meta);
  return ok(meta, r.body);
}
