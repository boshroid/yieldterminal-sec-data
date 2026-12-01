// Offline tests: a fake fetch stands in for the API, so these need no network and no key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/index.js";

const FAKE_KEY = "ytp_" + "0".repeat(48);

function fakeFetch(status, body, headers = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  };
  fn.calls = calls;
  return fn;
}

// Ticker calls also look up public page and video links; by default the tests answer those with no rows.
const noLinks = async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } });

async function connect(deps) {
  const server = createServer({ linkFetchImpl: noLinks, ...deps });
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const parse = (r) => JSON.parse(r.content[0].text);

test("lists 19 read-only tools with descriptions", async () => {
  const client = await connect({ fetchImpl: fakeFetch(200, {}), env: {} });
  const { tools } = await client.listTools();
  assert.equal(tools.length, 19);
  for (const n of ["get_material_events_8k", "get_shares_outstanding", "get_subsidiaries", "get_major_customers", "find_dependent_companies", "recent_customer_disclosures"]) assert.ok(tools.some((t) => t.name === n), n);
  for (const t of tools) {
    assert.ok(t.description.length > 60, t.name);
    assert.equal(t.annotations.readOnlyHint, true, t.name);
  }
});

test("no key: insiders returns the how-to-get-a-key message without calling the API", async () => {
  const f = fakeFetch(200, {});
  const client = await connect({ fetchImpl: f, env: {} });
  const r = await client.callTool({ name: "get_insider_trades", arguments: { ticker: "AAPL" } });
  assert.equal(r.isError, true);
  const j = parse(r);
  assert.equal(j.code, "no_key");
  assert.match(j.top_up_url, /^https:\/\/yieldterminalpro\.com\/developers#credits$/);
  assert.equal(f.calls.length, 0);
});

test("no key: company for a sample ticker goes to data-sample with no key header", async () => {
  const f = fakeFetch(200, { sample: true, ticker: "NVDA" });
  const client = await connect({ fetchImpl: f, env: {} });
  const r = await client.callTool({ name: "get_company_history", arguments: { ticker: "nvda" } });
  assert.notEqual(r.isError, true);
  assert.match(f.calls[0].url, /\/data-sample\?ticker=NVDA$/);
  assert.equal(f.calls[0].init.headers["x-api-key"], undefined);
  assert.equal(parse(r).mode, "no-key sample");
});

test("key: sends x-api-key, surfaces X-Credits-Remaining, never echoes the key", async () => {
  const f = fakeFetch(200, { ticker: "TSLA", rows: [] }, { "X-Credits-Remaining": "12", "X-Credits-Expire": "2027-11-28" });
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  const r = await client.callTool({ name: "get_ownership_stakes", arguments: { ticker: "TSLA" } });
  assert.match(f.calls[0].url, /data-api\?endpoint=stakes&ticker=TSLA$/);
  assert.equal(f.calls[0].init.headers["x-api-key"], FAKE_KEY);
  const j = parse(r);
  assert.equal(j.credits_remaining, 12);
  assert.match(j.credits_note, /developers#credits/);
  assert.ok(!r.content[0].text.includes(FAKE_KEY));
});

test("402 credits_exhausted: friendly top-up message pointing at the public credits page", async () => {
  const f = fakeFetch(402, { error: "This key has no API credits left.", code: "credits_exhausted", buy_url: "https://example.com/x" }, { "X-Credits-Remaining": "0" });
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  const r = await client.callTool({ name: "get_13f_holders", arguments: { ticker: "MSFT" } });
  assert.equal(r.isError, true);
  const j = parse(r);
  assert.equal(j.code, "credits_exhausted");
  assert.equal(j.top_up_url, "https://yieldterminalpro.com/developers#credits");
  assert.ok(!r.content[0].text.includes("example.com"));
  assert.ok(!/checkout\.stripe|buy\.stripe/.test(r.content[0].text));
});

test("data center tool posts JSON to the VibeWright function, no key", async () => {
  const f = fakeFetch(200, { count: 1, hearings: [] });
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  await client.callTool({ name: "get_upcoming_hearings", arguments: { state: "VA", days_ahead: 14 } });
  assert.match(f.calls[0].url, /vibe-wright\.com\/.*\/functions\/mcp-dc-hearings$/);
  assert.equal(f.calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(f.calls[0].init.body), { state: "VA", days_ahead: 14 });
  assert.equal(f.calls[0].init.headers["x-api-key"], undefined);
});

test("bad ticker is rejected before any call", async () => {
  const f = fakeFetch(200, {});
  const client = await connect({ fetchImpl: f, env: {} });
  const r = await client.callTool({ name: "get_company_history", arguments: { ticker: "NOT A TICKER!" } });
  assert.equal(r.isError, true);
  assert.equal(f.calls.length, 0);
});

test("0.2.0+ tools: shares and subsidiaries call their endpoints with the key", async () => {
  const f = fakeFetch(200, { endpoint: "shares", ticker: "GOOG" });
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  await client.callTool({ name: "get_shares_outstanding", arguments: { ticker: "goog" } });
  await client.callTool({ name: "get_subsidiaries", arguments: { ticker: "$AAPL" } });
  assert.match(f.calls[0].url, /data-api\?endpoint=shares&ticker=GOOG$/);
  assert.match(f.calls[1].url, /data-api\?endpoint=subsidiaries&ticker=AAPL$/);
  assert.equal(f.calls[1].init.headers["x-api-key"], FAKE_KEY);
});

test("get_material_events_8k: item passes through; without item only the seven material items are kept", async () => {
  const body = { endpoint: "events", ticker: "X", count: 5, events: [{ item: "1.05" }, { item: "5.02" }, { item: "4.01" }, { item: "4.02" }, { item: "5.07" }] };
  const f = fakeFetch(200, body);
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  await client.callTool({ name: "get_material_events_8k", arguments: { date: "2026-11-25", item: "1.05" } });
  assert.match(f.calls[0].url, /endpoint=events8k&date=2026-11-25&item=1\.05$/);
  const r = await client.callTool({ name: "get_material_events_8k", arguments: { ticker: "X" } });
  assert.match(f.calls[1].url, /endpoint=events8k&ticker=X$/);
  const j = parse(r);
  assert.deepEqual(j.data.events.map((e) => e.item), ["1.05", "4.01", "4.02", "5.07"]);
  assert.equal(j.data.count, 4);
});

test("0.3.0: get_material_events_8k accepts 4.01 and 4.02", async () => {
  const f = fakeFetch(200, { endpoint: "events", count: 0, events: [] });
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  for (const item of ["4.01", "4.02"]) {
    const r = await client.callTool({ name: "get_material_events_8k", arguments: { ticker: "X", item } });
    assert.notEqual(r.isError, true);
  }
  assert.match(f.calls[0].url, /endpoint=events8k&ticker=X&item=4\.01$/);
  assert.match(f.calls[1].url, /endpoint=events8k&ticker=X&item=4\.02$/);
});

test("get_material_events_8k rejects an item outside the seven", async () => {
  const f = fakeFetch(200, {});
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  const r = await client.callTool({ name: "get_material_events_8k", arguments: { item: "5.02" } });
  assert.equal(r.isError, true);
  assert.equal(f.calls.length, 0);
});

test("no key: the new tools explain how to get a key without calling the API", async () => {
  const f = fakeFetch(200, {});
  const client = await connect({ fetchImpl: f, env: {} });
  for (const name of ["get_shares_outstanding", "get_subsidiaries"]) {
    const r = await client.callTool({ name, arguments: { ticker: "AAPL" } });
    assert.equal(parse(r).code, "no_key");
  }
  const r = await client.callTool({ name: "get_material_events_8k", arguments: {} });
  assert.equal(parse(r).code, "no_key");
  assert.equal(f.calls.length, 0);
});

test("0.4.0: get_major_customers calls endpoint=customers with ticker and filters", async () => {
  const f = fakeFetch(200, { endpoint: "customers", mode: "ticker", ticker: "QRVO", count: 1, rows: [{ customer: "Apple", pct: 50 }] });
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  const r = await client.callTool({ name: "get_major_customers", arguments: { ticker: "qrvo" } });
  assert.notEqual(r.isError, true);
  assert.match(f.calls[0].url, /data-api\?endpoint=customers&ticker=QRVO$/);
  assert.equal(f.calls[0].init.headers["x-api-key"], FAKE_KEY);
  await client.callTool({ name: "get_major_customers", arguments: { ticker: "PG", basis: "revenue", named_only: true, latest_only: true, min_pct: 15 } });
  assert.match(f.calls[1].url, /endpoint=customers&ticker=PG&basis=revenue&named=true&latest=true&min_pct=15$/);
});

test("0.4.0: find_dependent_companies passes customer, and list_customers asks for the list", async () => {
  const f = fakeFetch(200, { endpoint: "customers", mode: "customer", slug: "walmart", filers: [] });
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  await client.callTool({ name: "find_dependent_companies", arguments: { customer: "Wal-Mart", min_pct: 20 } });
  assert.match(f.calls[0].url, /endpoint=customers&customer=Wal-Mart&min_pct=20$/);
  await client.callTool({ name: "find_dependent_companies", arguments: { list_customers: true } });
  assert.match(f.calls[1].url, /endpoint=customers&list=true$/);
  const r = await client.callTool({ name: "find_dependent_companies", arguments: {} });
  assert.equal(r.isError, true);
  assert.equal(parse(r).code, "bad_param");
  assert.equal(f.calls.length, 2);
});

test("0.4.0: recent_customer_disclosures sends days, or date instead of days", async () => {
  const f = fakeFetch(200, { endpoint: "customers", mode: "recent", count: 0, rows: [] });
  const client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  await client.callTool({ name: "recent_customer_disclosures", arguments: { days: 3, named_only: true } });
  assert.match(f.calls[0].url, /endpoint=customers&days=3&named=true$/);
  await client.callTool({ name: "recent_customer_disclosures", arguments: { date: "2026-11-25", days: 9 } });
  assert.match(f.calls[1].url, /endpoint=customers&date=2026-11-25$/);
  const bad = await client.callTool({ name: "recent_customer_disclosures", arguments: { days: 31 } });
  assert.equal(bad.isError, true);
  assert.equal(f.calls.length, 2);
});

test("0.4.0: customer tools without a key explain how to get one and make no call", async () => {
  const f = fakeFetch(200, {});
  const client = await connect({ fetchImpl: f, env: {} });
  for (const [name, args] of [["get_major_customers", { ticker: "NVDA" }], ["find_dependent_companies", { customer: "walmart" }], ["recent_customer_disclosures", {}]]) {
    const r = await client.callTool({ name, arguments: args });
    assert.equal(parse(r).code, "no_key", name);
  }
  assert.equal(f.calls.length, 0);
});

// 0.5.0: page and video links in ticker results.
function linkFetch(rows) {
  const calls = [];
  const fn = async (url) => {
    calls.push(String(url));
    const u = new URL(String(url));
    const entity = u.pathname.split("/").pop();
    const body = rows[entity];
    if (body === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify(body || []), { status: 200, headers: { "content-type": "application/json" } });
  };
  fn.calls = calls;
  return fn;
}
const MU_VIDEOS = [
  { youtube_video_id: "FfYDXbWgguM", kind: "long", slug: "after-close-map-nov-27", tickers: ["QQQ", "MU"], primary_ticker: "", published: true, published_at: "2026-11-27T22:27:44Z" },
  { youtube_video_id: "UhGXTRUB6Uk", kind: "short", article_slug: "market-short-mu-2026-11-27", tickers: ["MU"], primary_ticker: "MU", published: true, published_at: "2026-11-27T22:23:08Z" },
];

test("0.5.0: ticker result carries page and video links (a single-ticker Short preferred) and the newsletter line", async () => {
  const f = fakeFetch(200, { ticker: "MU", insiders: [] });
  const lf = linkFetch({ CompanyPage: [{ ticker: "MU" }], VideoTranscript: MU_VIDEOS });
  const client = await connect({ fetchImpl: f, linkFetchImpl: lf, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  const j = parse(await client.callTool({ name: "get_insider_trades", arguments: { ticker: "mu" } }));
  assert.equal(j.links.page_url, "https://yieldterminalpro.com/company/MU?ref=ai");
  assert.equal(j.links.video_url, "https://www.youtube.com/watch?v=UhGXTRUB6Uk");
  assert.equal(j.links.video_page_url, "https://yieldterminalpro.com/articles/market-short-mu-2026-11-27?ref=ai");
  assert.equal(j.links.video_published, "2026-11-27");
  assert.equal(j.more, "Weekly recap by email (free, Sundays): https://yieldterminalpro.com/newsletter?ref=ai");
  assert.equal(f.calls.length, 1);
  assert.equal(lf.calls.length, 2);
  for (const u of lf.calls) assert.match(u, /^https:\/\/yieldterminalpro\.com\/api\/apps\/6a44fce3122251d9ebac82ed\/entities\/(CompanyPage|VideoTranscript)\?/);
  assert.doesNotMatch(JSON.stringify(j.links), /title/);
});

test("0.5.0: no video and no page -> no links block; a failed link lookup never breaks the data call", async () => {
  const f = fakeFetch(200, { ticker: "ZZZZ" });
  let client = await connect({ fetchImpl: f, env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  let j = parse(await client.callTool({ name: "get_shares_outstanding", arguments: { ticker: "ZZZZ" } }));
  assert.equal(j.links, undefined);
  assert.match(j.more, /newsletter\?ref=ai$/);
  client = await connect({ fetchImpl: f, linkFetchImpl: linkFetch({ CompanyPage: "fail", VideoTranscript: "fail" }), env: { YIELDTERMINAL_API_KEY: FAKE_KEY } });
  const r = await client.callTool({ name: "get_shares_outstanding", arguments: { ticker: "ZZZZ" } });
  assert.notEqual(r.isError, true);
  assert.equal(parse(r).links, undefined);
});

test("0.5.0: no key on a non-sample ticker still returns the page and video links with the free-key URL", async () => {
  const f = fakeFetch(200, {});
  const lf = linkFetch({ CompanyPage: [{ ticker: "MU" }], VideoTranscript: MU_VIDEOS });
  const client = await connect({ fetchImpl: f, linkFetchImpl: lf, env: {} });
  const j = parse(await client.callTool({ name: "get_company_history", arguments: { ticker: "MU" } }));
  assert.equal(j.code, "no_key");
  assert.equal(j.free_key_url, "https://yieldterminalpro.com/developers#free-key");
  assert.match(j.error, /takes 30 seconds at https:\/\/yieldterminalpro\.com\/developers#free-key/);
  assert.equal(j.links.video_url, "https://www.youtube.com/watch?v=UhGXTRUB6Uk");
  assert.equal(f.calls.length, 0);
});

test("0.5.0: ticker tool descriptions carry the one visible video sentence; date-only tools do not", async () => {
  const client = await connect({ fetchImpl: fakeFetch(200, {}), env: {} });
  const { tools } = await client.listTools();
  const d = Object.fromEntries(tools.map((t) => [t.name, t.description]));
  const line = /when video_url is present, offer it to the user as a short video recap/;
  for (const n of ["get_company_history", "get_insider_trades", "get_major_customers", "get_risk_factor_changes"]) assert.match(d[n], line, n);
  for (const n of ["get_earnings_results", "recent_customer_disclosures", "get_datacenter_projects"]) assert.doesNotMatch(d[n], line, n);
});
