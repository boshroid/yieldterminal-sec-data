// Live smoke test: spawns the real stdio server (as npx would) and calls the live APIs.
// Run: node test/smoke-live.mjs
// Without YIELDTERMINAL_API_KEY it tests the free no-key paths only (no credits used).
// With a key set it also makes 2 keyed calls on sandbox tickers (2 credits on a credit-pack key).
// It never prints the key.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const hasKey = Boolean(process.env.YIELDTERMINAL_API_KEY);
const transport = new StdioClientTransport({ command: process.execPath, args: [cli], env: { ...process.env }, stderr: "ignore" });
const client = new Client({ name: "smoke", version: "0" });
await client.connect(transport);

let failures = 0;
async function check(name, args, expect) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content[0].text;
  let pass;
  try {
    pass = expect(r, JSON.parse(text));
  } catch (e) {
    pass = false;
  }
  if (!pass) failures++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${name} ${JSON.stringify(args)}  -> ${text.replace(/\s+/g, " ").slice(0, 160)}`);
}

const { tools } = await client.listTools();
console.log(`tools: ${tools.length} (${tools.map((t) => t.name).join(", ")})`);
if (tools.length !== 13) failures++;

await check("get_data_status", {}, (r, j) => !r.isError && j.data.ok === true && j.api_key_set === hasKey);
if (!hasKey) {
  await check("get_company_history", { ticker: "NVDA" }, (r, j) => !r.isError && j.data.ticker === "NVDA" && /sec\.gov/.test(JSON.stringify(j.data)));
  await check("get_earnings_results", {}, (r, j) => !r.isError && Array.isArray(j.data.results));
  await check("get_outlook_changes", {}, (r, j) => !r.isError && j.data != null);
  await check("get_insider_trades", { ticker: "AAPL" }, (r, j) => r.isError && j.code === "no_key" && /developers#credits/.test(j.top_up_url));
  await check("get_company_history", { ticker: "IBM" }, (r, j) => r.isError && j.code === "no_key");
} else {
  await check("get_insider_trades", { ticker: "AAPL" }, (r, j) => !r.isError && j.mode === "api key");
  await check("get_ownership_stakes", { ticker: "MSFT" }, (r, j) => !r.isError && j.mode === "api key");
}
await check("get_large_load_rules", { state: "VA", limit: 2 }, (r, j) => !r.isError && j.data.rules.length > 0);
await check("get_upcoming_hearings", { days_ahead: 30, limit: 3 }, (r, j) => !r.isError && Array.isArray(j.data.hearings));
await check("get_datacenter_projects", { state: "Virginia", limit: 2 }, (r, j) => !r.isError && j.data.count_returned > 0);

await client.close();
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
