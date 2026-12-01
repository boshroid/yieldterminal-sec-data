// Live check of the 0.5.0 links: spawns the real stdio server (as npx would) with NO key and calls ticker tools.
// Run: node test/links-live.mjs [TICKER ...]   (default NVDA MU TJX). Uses no credits.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const env = { ...process.env };
delete env.YIELDTERMINAL_API_KEY;
const transport = new StdioClientTransport({ command: process.execPath, args: [cli], env, stderr: "ignore" });
const client = new Client({ name: "links-live", version: "0" });
await client.connect(transport);

const tickers = process.argv.slice(2).length ? process.argv.slice(2) : ["NVDA", "MU", "TJX"];
for (const t of tickers) {
  const r = await client.callTool({ name: "get_company_history", arguments: { ticker: t } });
  const j = JSON.parse(r.content[0].text);
  const shown = { isError: Boolean(r.isError), mode: j.mode, code: j.code, links: j.links ?? null, more: j.more };
  if (j.data) shown.data_ticker = j.data.ticker;
  console.log(`== get_company_history ${t}\n${JSON.stringify(shown, null, 1)}`);
}
await client.close();
