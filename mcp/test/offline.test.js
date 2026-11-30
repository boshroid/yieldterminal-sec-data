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

async function connect(deps) {
  const server = createServer(deps);
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const parse = (r) => JSON.parse(r.content[0].text);

test("lists 13 read-only tools with descriptions", async () => {
  const client = await connect({ fetchImpl: fakeFetch(200, {}), env: {} });
  const { tools } = await client.listTools();
  assert.equal(tools.length, 13);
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
