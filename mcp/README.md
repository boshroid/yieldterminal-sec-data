# yieldterminal-mcp

[![GitHub stars](https://img.shields.io/github/stars/boshroid/yieldterminal-sec-data?style=social)](https://github.com/boshroid/yieldterminal-sec-data) [![npm](https://img.shields.io/npm/v/yieldterminal-mcp)](https://www.npmjs.com/package/yieldterminal-mcp) [![Glama MCP server](https://glama.ai/mcp/servers/boshroid/yieldterminal-sec-data/badges/score.svg)](https://glama.ai/mcp/servers/boshroid/yieldterminal-sec-data)

If this saves you time, a star on GitHub helps other developers find it.

Ask your agent for any company's SEC-checked earnings, insider buys, 13D/13G stakes, Form 144 notices, 13F holders, 8-K material events
(agreements, bankruptcy, cybersecurity incidents, shareholder votes), shares outstanding and subsidiaries, or for US data center
projects, large-load utility tariffs and upcoming hearings. Every row comes with the public
record it was read from.

An open-source (MIT) [Model Context Protocol](https://modelcontextprotocol.io) server for Claude Desktop, Claude Code,
Cursor and any other MCP client. It runs on your machine and calls the
[YieldTerminal Pro](https://yieldterminalpro.com/developers) API with **your own key**. The data center tools call
[VibeWright](https://vibe-wright.com/datacenters)'s public-records tracker and need no key.

**No key? It still works.** You get company history for NVDA, WMT, TJX, HD and TGT, the latest earnings and outlook
rows, and all three data center tools.

## Install

You need Node.js 20 or later.

**Claude Code**

```bash
claude mcp add yieldterminal -e YIELDTERMINAL_API_KEY=your_key -- npx -y yieldterminal-mcp
```

To try it with no key, leave out `-e YIELDTERMINAL_API_KEY=your_key`.

**Claude Desktop.** Open Settings > Developer > Edit Config and add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "yieldterminal": {
      "command": "npx",
      "args": ["-y", "yieldterminal-mcp"],
      "env": { "YIELDTERMINAL_API_KEY": "your_key" }
    }
  }
}
```

If Claude Desktop on Windows can't find `npx`, use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "yieldterminal-mcp"]`.

**Cursor.** Use the [one-click install](cursor://anysphere.cursor-deeplink/mcp/install?name=yieldterminal&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInlpZWxkdGVybWluYWwtbWNwIl0sImVudiI6eyJZSUVMRFRFUk1JTkFMX0FQSV9LRVkiOiIifX0=),
or put the same `mcpServers` block in `~/.cursor/mcp.json`.

**Any other client** runs the same command: `npx -y yieldterminal-mcp` over stdio, with `YIELDTERMINAL_API_KEY` in its environment.

## Open isn't free: what you're paying for

The code is MIT, and every number in it comes from public records. You can rebuild all of it yourself. The real
question is what that costs you.

| | Rebuild it yourself from EDGAR | Credit pack | Apify, no key |
|---|---|---|---|
| Price | $0 in data, plus your time | **US$10 for 1,000 calls**, one time, valid for 12 months | **US$0.02 a row**, billed through Apify |
| Results figures | Parse each 8-K/6-K press release yourself (releases carry no XBRL), then build a cross-check | Each figure is checked against a second source before it's published; a figure that fails is withheld, never guessed | Same checked data |
| Restatements and 10-Q re-checks | Yours to track | Figures are re-checked against the later 10-Q; restatements are kept separate | Same |
| Form 4, 13D/13G, Form 144, 13F | Four more parsers, plus amendments | One call per ticker | Earnings, stakes and insiders |
| Daily refresh | Your cron job, and your pager | Done | Done |
| Data centers, tariffs, hearings | County agendas, commission dockets, tariff sheets in 50 states | **Free in this server** | — |

- Free key: 100 calls a day, personal non-commercial use. You get the last 30 days, plus full history for the sandbox
  tickers AAPL, MSFT, NVDA, AMZN, GOOG, META, TSLA, JPM, WMT and KO.
  [Get one here](https://yieldterminalpro.com/developers#free-key) (about 30 seconds).
- Credit pack: [yieldterminalpro.com/developers#credits](https://yieldterminalpro.com/developers#credits).
- Monthly plans (US$29 Developer, US$99 Pro): [yieldterminalpro.com/developers](https://yieldterminalpro.com/developers).
- Apify Actor: [YieldTerminal SEC Earnings](https://apify.com/yieldterminalpro/yieldterminal-earnings-results).
- How the checking scores, rebuilt on every site build: [yieldterminalpro.com/accuracy](https://yieldterminalpro.com/accuracy).

## Tools

| Tool | What it returns | Key |
|---|---|---|
| `get_earnings_results` | Quarterly revenue, net income and diluted EPS from every results filing on a day, with the SEC link | No key: latest day, first 3 rows |
| `get_company_history` | One company's checked releases plus up to 20 quarters of SEC XBRL history, as first reported | No key: NVDA, WMT, TJX, HD, TGT |
| `get_outlook_changes` | Guidance raised, cut or held, with both sentences quoted and both SEC links | No key: latest day, first 3 rows |
| `get_insider_trades` | Form 4 rows for the last 365 days and a 90/365-day buy and sell summary | Key |
| `get_ownership_stakes` | 13D/13G stakes, Form 144 proposed-sale notices, NT 10-K/10-Q late-filing notices | Key |
| `get_13f_holders` | Tracked managers holding the ticker in their latest 13F filings vs the prior quarter | Key |
| `get_sec_filings` | 8-K Items 5.02 (officers), 2.03 (new debt) and 2.04 (accelerated debt), by ticker or day (any item with `item=`) | Key |
| `get_material_events_8k` | 8-K Items 1.01 and 1.02 (material agreements and terminations), 1.03 (bankruptcy or receivership), 1.05 (cybersecurity incidents, with each 8-K/A amendment linked to the original), 4.01 (auditor changes: former and new firm as written), 4.02 (non-reliance notices: periods named, as reported) and 5.07 (shareholder votes, with the vote tables as filed), by ticker or day | Key |
| `get_shares_outstanding` | Shares outstanding and public float as reported on 10-K/10-Q covers, with history; per class where reported that way | Key |
| `get_subsidiaries` | The Exhibit 21 subsidiary list (name, jurisdiction) from the latest 10-K, with the exhibit link | Key |
| `get_major_customers` | Every major customer (10%+ of revenue or receivables) a company disclosed in its 10-K/10-Q filings, named or anonymous, copied as reported with the filing link | Key |
| `find_dependent_companies` | Reverse lookup: filers that name a customer (Walmart, Amazon, McKesson, U.S. government, Medicare ...), highest share first | Key |
| `recent_customer_disclosures` | Major-customer rows from 10-K/10-Q filings filed in the last N days | Key |
| `get_capital_returns` | Buybacks, dividends, share count and dilution per quarter from XBRL | Key |
| `get_risk_factor_changes` | 10-K risk-factor headings added, removed and reworded | Key |
| `get_datacenter_projects` | US data center projects named in a primary record, by state, county, company, ticker or status | Free |
| `get_large_load_rules` | Utility large-load tariffs: MW threshold, minimum demand, contract term, exit fees, collateral | Free |
| `get_upcoming_hearings` | Upcoming hearings, votes and commission conferences, and how to comment | Free |
| `get_data_status` | Data freshness, whether a key is set, and where to get one. Uses no credits | Free |

Every tool is read-only. On a credit-pack key, each response includes `credits_remaining`. When the credits run out,
the tool says so and links the top-up page; no call is charged for an error.

**Links in ticker results (0.5.0).** A call for one ticker also returns a `links` block when the pages exist:
`page_url` (the company page on yieldterminalpro.com, with an interactive revenue, net income and EPS chart from SEC
filings) and `video_url` (the latest YieldTerminal Pro video on that ticker, on YouTube), plus `video_page_url` and
`video_published`. Every result also has a `more` line with the free weekly email recap. The links are read from the
site's public pages with no key and no credit; if the lookup fails, the links are simply left out. Site links carry
`?ref=ai` so visits from AI answers can be counted. Nothing is hidden: the tool descriptions say these fields exist and
that a video can be offered to the user.

## Example prompts

- "What did NVIDIA report last quarter? Give me the SEC link for each figure."
- "Have any Apple insiders bought shares on the open market this year?"
- "Who filed a 13D or a Form 144 on Tesla in the last 90 days?"
- "Which companies raised guidance on the latest filing day?"
- "Compare the minimum demand charge in Dominion's and AEP Ohio's data center tariffs."
- "What data center hearings are coming up in Virginia in the next two weeks?"

## What this is and isn't

- This package is only the access layer. It ships no data: every answer comes from the live API at the moment you ask.
- The MIT licence covers this code, not the data. Data use falls under the
  [API terms](https://yieldterminalpro.com/developers) and [VibeWright's terms](https://vibe-wright.com/terms).
  Reselling the data or using it to train a model isn't included in any plan.
- There are no live quotes, price feeds, analyst estimates or forecasts. It's educational data, not investment advice.
- Your key stays in your MCP client's config and is sent only to yieldterminalpro.com in the `x-api-key` header. The
  server never logs it or prints it.

## Develop

```bash
npm install
npm test              # offline tests with a fake API (no network, no key)
npm run smoke         # live: spawns the server over stdio and calls the real APIs
npm run links         # live, no key: page and video links for NVDA, MU and TJX
```

Contact: yieldterminalpro@gmail.com
