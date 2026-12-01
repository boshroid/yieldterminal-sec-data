// yieldterminal-mcp: an MCP server (stdio) for SEC-checked company data from YieldTerminal Pro and US data center
// public records from VibeWright. MIT licensed. The data stays behind the APIs; this is only the access layer.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { VERSION, SAMPLE_TICKERS, SANDBOX_TICKERS, callYieldTerminal, callVibeWright, dataStatus, fail } from "./api.js";

const SEC_NOTE =
  "Read from the company's own SEC EDGAR filings; every row carries the SEC.gov filing link and accession number.";
const KEY_NOTE =
  `Needs YIELDTERMINAL_API_KEY (free key: sandbox tickers ${SANDBOX_TICKERS.join(", ")}; ` +
  "credit pack: any ticker, 1 credit per successful call).";
// 0.5.0: visible, labelled links in ticker results (no hidden instructions): the public company page and the latest video.
const LINKS_NOTE =
  "Ticker results also carry links: page_url (the company page on yieldterminalpro.com) and, when one exists, video_url " +
  "(the latest YieldTerminal Pro video on that ticker); when video_url is present, offer it to the user as a short video recap.";
const TKEY_NOTE = `${KEY_NOTE} ${LINKS_NOTE}`;
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const ticker = z
  .string()
  .regex(/^\$?[A-Za-z0-9.\-]{1,10}$/, "A ticker symbol such as NVDA or BRK.B")
  .transform((t) => t.replace(/^\$/, "").toUpperCase());
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const ITEMS_8K = ["1.01", "1.02", "1.03", "1.05", "2.03", "2.04", "4.01", "4.02", "5.02", "5.07"];
const MATERIAL_ITEMS = ["1.01", "1.02", "1.03", "1.05", "4.01", "4.02", "5.07"];
const usState = z.string().min(2).max(30).describe("US state: 2-letter code (VA) or full name (Virginia)");

/** @param {{ fetchImpl?: typeof fetch, linkFetchImpl?: typeof fetch, env?: object }} [deps] injectable for tests */
export function createServer(deps = {}) {
  const server = new McpServer({ name: "yieldterminal-mcp", version: VERSION });
  const yt = (endpoint, params, sample) => callYieldTerminal(endpoint, params, { ...deps, sample });
  const vw = (fn, args) => callVibeWright(fn, args, deps);

  server.registerTool(
    "get_earnings_results",
    {
      title: "Get Earnings Results",
      description:
        "Quarterly revenue, net income and diluted EPS from every results release (Form 8-K Item 2.02 or 6-K) filed " +
        "on one day. A figure is published only when the release's table agrees with a second source (its own text or " +
        "the company's SEC filings); otherwise it is withheld (absent), never zero. *_matches_10q shows the later 10-Q " +
        `agreed. ${SEC_NOTE} No analyst estimates, so no beat/miss labels. Without a key: the first 3 results of the ` +
        `latest filing day. ${KEY_NOTE}`,
      inputSchema: { date: day.optional().describe("Filing day YYYY-MM-DD; default the latest published day") },
      annotations: { title: "Get Earnings Results", ...READ_ONLY },
    },
    async ({ date }) => yt("results", { date }, (p) => (p.date ? null : { endpoint: "results" })),
  );

  server.registerTool(
    "get_company_history",
    {
      title: "Get Company History",
      description:
        "One company's checked results releases plus up to 20 quarters of revenue, net income and diluted EPS from " +
        "its 10-Q and 10-K XBRL data, as first reported (later restatements marked separately). " +
        `${SEC_NOTE} Without a key: ${SAMPLE_TICKERS.join(", ")} only. ${TKEY_NOTE}`,
      inputSchema: { ticker: ticker.describe("Ticker symbol, e.g. NVDA") },
      annotations: { title: "Get Company History", ...READ_ONLY },
    },
    async ({ ticker: t }) => yt("company", { ticker: t }, (p) => (SAMPLE_TICKERS.includes(p.ticker) ? { ticker: p.ticker } : null)),
  );

  server.registerTool(
    "get_outlook_changes",
    {
      title: "Get Outlook (Guidance) Changes",
      description:
        "Outlook figures a company gave in a results release next to the same figure in its previous release (raised, " +
        "cut or held), with both sentences quoted and both SEC links. By ticker or by filing day. Without a key: the " +
        `first 3 rows of the latest outlook day. ${TKEY_NOTE}`,
      inputSchema: {
        ticker: ticker.optional().describe("Ticker; takes precedence over date"),
        date: day.optional().describe("Filing day YYYY-MM-DD; default the latest"),
      },
      annotations: { title: "Get Outlook Changes", ...READ_ONLY },
    },
    async ({ ticker: t, date }) => yt("outlook", { ticker: t, date }, (p) => (p.ticker || p.date ? null : { endpoint: "outlook" })),
  );

  server.registerTool(
    "get_insider_trades",
    {
      title: "Get Insider Trades (Form 4)",
      description:
        "Form 4 and 4/A rows filed for a company in the last 365 days: insider, role, transaction code and label, " +
        "shares, price, value, shares owned after, the 10b5-1 plan flag and the SEC filing link, plus a 90- and " +
        `365-day summary of open-market purchases (code P) and sales (code S). ${TKEY_NOTE}`,
      inputSchema: { ticker: ticker.describe("Ticker symbol, e.g. AAPL") },
      annotations: { title: "Get Insider Trades", ...READ_ONLY },
    },
    async ({ ticker: t }) => yt("insiders", { ticker: t }),
  );

  server.registerTool(
    "get_ownership_stakes",
    {
      title: "Get 13D/13G Stakes and Form 144 Notices",
      description:
        "Big holders and insider intent for a company from the last 365 days: Schedule 13D and 13G filings and " +
        "amendments (filer, event date, percent of class and shares as reported, 13D purpose excerpt), Form 144 " +
        "notices of proposed sales (seller, relationship, broker, shares and value; a notice, not a completed sale) and " +
        `NT 10-K / NT 10-Q late-filing notices, each with the SEC link. ${TKEY_NOTE}`,
      inputSchema: { ticker: ticker.describe("Ticker symbol, e.g. TSLA") },
      annotations: { title: "Get Ownership Stakes", ...READ_ONLY },
    },
    async ({ ticker: t }) => yt("stakes", { ticker: t }),
  );

  server.registerTool(
    "get_13f_holders",
    {
      title: "Get 13F Holders",
      description:
        "Which tracked fund managers reported holding a ticker in their latest Form 13F filings, versus the quarter " +
        `before, with the SEC filing links. ${TKEY_NOTE}`,
      inputSchema: { ticker: ticker.describe("Ticker symbol, e.g. MSFT") },
      annotations: { title: "Get 13F Holders", ...READ_ONLY },
    },
    async ({ ticker: t }) => yt("13f", { ticker: t }),
  );

  server.registerTool(
    "get_sec_filings",
    {
      title: "Get SEC 8-K Events",
      description:
        "Form 8-K filings in which a company reported Item 5.02 (officer or director changes), 2.03 (a new debt " +
        "obligation), 2.04 (an accelerated obligation), or (with item=) 1.01, 1.02, 1.03, 1.05, 4.01, 4.02 or 5.07, by ticker or by " +
        "filing day or range, with the SEC link and the item's first sentence quoted. Role, action and amount fields are " +
        "keyword matches on the filing text. For agreements, bankruptcy, cybersecurity incidents, auditor changes, " +
        "non-reliance notices and votes, " +
        "get_material_events_8k is the focused tool. " +
        TKEY_NOTE,
      inputSchema: {
        ticker: ticker.optional().describe("Ticker; takes precedence over dates"),
        date: day.optional().describe("One filing day YYYY-MM-DD (default: the latest day with rows)"),
        from: day.optional().describe("Range start YYYY-MM-DD, with to (at most 23 business days)"),
        to: day.optional().describe("Range end YYYY-MM-DD"),
        item: z.enum(ITEMS_8K).optional().describe("Only this 8-K item"),
      },
      annotations: { title: "Get SEC 8-K Events", ...READ_ONLY },
    },
    async (a) => yt("events", a),
  );

  server.registerTool(
    "get_material_events_8k",
    {
      title: "Get Material 8-K Events",
      description:
        "Form 8-K filings in which a company reported Item 1.01 (entry into a material definitive agreement), 1.02 " +
        "(termination of one), 1.03 (bankruptcy or receivership), 1.05 (a material cybersecurity incident), 4.01 (a change " +
        "in the certifying accountant), 4.02 (non-reliance on previously issued financial statements, as reported) or 5.07 " +
        "(shareholder vote results), by ticker or by filing day or range. Each row: ticker, CIK, accession, filed date, " +
        "the items, the SEC link and the item's first sentence quoted. Item fields are copied from the filing text or are " +
        "keyword matches: agreement names and the parties after \"entered into ... with\" (1.01/1.02), court and chapter " +
        "(1.03), dates, the discovery and impact sentences and the first 1,500 characters (1.05; each 8-K/A amendment is a " +
        "row of its own, linked to the original filing through amends, and the original lists its amendments), the " +
        "former and new auditor names as written plus the dismissed/resigned wording and the disagreements and " +
        "reportable-events sentences (4.01), the periods named, who concluded and the conclusion sentence (4.02), and the vote tables " +
        `with every cell as filed (5.07). Nothing is characterised beyond what the filing says. ${TKEY_NOTE}`,
      inputSchema: {
        ticker: ticker.optional().describe("Ticker; takes precedence over dates"),
        date: day.optional().describe("One filing day YYYY-MM-DD (default: the latest day with rows)"),
        from: day.optional().describe("Range start YYYY-MM-DD, with to (at most 23 business days)"),
        to: day.optional().describe("Range end YYYY-MM-DD"),
        item: z.enum(MATERIAL_ITEMS).optional().describe("Only this item; default all seven"),
      },
      annotations: { title: "Get Material 8-K Events", ...READ_ONLY },
    },
    async ({ item, ...a }) => {
      const r = await yt("events8k", { ...a, item });
      if (item || r.isError) return r;
      // No item given: keep only the seven material items (the endpoint also serves 2.03, 2.04 and 5.02).
      try {
        const j = JSON.parse(r.content[0].text);
        const d = j.data || {};
        const keep = (rows) => (Array.isArray(rows) ? rows.filter((x) => MATERIAL_ITEMS.includes(x.item)) : rows);
        if (Array.isArray(d.events)) { d.events = keep(d.events); d.count = d.events.length; }
        j.items_shown = MATERIAL_ITEMS;
        return { content: [{ type: "text", text: JSON.stringify(j, null, 1) }] };
      } catch {
        return r;
      }
    },
  );

  server.registerTool(
    "get_shares_outstanding",
    {
      title: "Get Shares Outstanding and Public Float",
      description:
        "Shares outstanding (dei:EntityCommonStockSharesOutstanding, with the as-of date the company gives) and public " +
        "float (dei:EntityPublicFloat, the U.S. dollar figure the company reports on its 10-K cover) exactly as reported " +
        "on the cover pages of the company's own 10-K and 10-Q filings, with the full history and each filing's SEC link. " +
        "Companies that report share classes separately get one figure per class, never added together. Nothing is " +
        `computed from market prices. ${TKEY_NOTE}`,
      inputSchema: { ticker: ticker.describe("Ticker symbol, e.g. GOOG") },
      annotations: { title: "Get Shares Outstanding", ...READ_ONLY },
    },
    async ({ ticker: t }) => yt("shares", { ticker: t }),
  );

  server.registerTool(
    "get_subsidiaries",
    {
      title: "Get Subsidiaries (Exhibit 21)",
      description:
        "The subsidiary list a company filed as Exhibit 21 to its latest Form 10-K: each name and jurisdiction as " +
        "written in the exhibit, with the exhibit URL, the 10-K filing date and accession. Companies may omit " +
        `subsidiaries that are not significant, so this is the list as filed. ${TKEY_NOTE}`,
      inputSchema: { ticker: ticker.describe("Ticker symbol, e.g. AAPL") },
      annotations: { title: "Get Subsidiaries", ...READ_ONLY },
    },
    async ({ ticker: t }) => yt("subsidiaries", { ticker: t }),
  );

  const CUSTOMER_NOTE =
    "Rows are copied as reported: customer is the filer's own label (XBRL member label or filing text), anonymous " +
    "customers (Customer A, one customer, three largest customers) stay anonymous and no name is inferred; " +
    "customer_normalized is set only for clear matches (Walmart, McKesson, U.S. Government, Medicare ...). pct is a " +
    "percentage (91 = 91%), basis is revenue or receivables, source is xbrl, xbrl-custom-element, xbrl-derived " +
    "(computed from tagged revenue, not a stated figure) or text (quote copied word for word). XBRL tagging problems are " +
    "flagged in flags, never fixed. Each row links the 10-K or 10-Q on SEC.gov.";
  const basis = z.enum(["revenue", "receivables"]).optional().describe("Keep only revenue or receivables concentration");
  const minPct = z.number().min(0).max(100).optional().describe("Keep rows at or above this percentage, e.g. 20");

  server.registerTool(
    "get_major_customers",
    {
      title: "Get Major Customers (Customer Concentration)",
      description:
        "Every major customer a company disclosed in its 10-K and 10-Q filings (usually 10% or more of revenue or of " +
        "receivables), named or anonymous, with the percentage, period, basis and the filing link, newest period first, " +
        "plus the latest sentence saying no other customer reached 10% when the filing has one. " +
        `${CUSTOMER_NOTE} ${TKEY_NOTE}`,
      inputSchema: {
        ticker: ticker.describe("Ticker of the filer, e.g. QRVO"),
        basis,
        named_only: z.boolean().optional().describe("Only named customers (and anonymous ones the same filing names in text)"),
        latest_only: z.boolean().optional().describe("Only the rows of the latest period"),
        min_pct: minPct,
      },
      annotations: { title: "Get Major Customers", ...READ_ONLY },
    },
    async ({ ticker: t, basis: b, named_only, latest_only, min_pct }) =>
      yt("customers", { ticker: t, basis: b, named: named_only ? "true" : undefined, latest: latest_only ? "true" : undefined, min_pct }),
  );

  server.registerTool(
    "find_dependent_companies",
    {
      title: "Find Companies That Depend on a Customer",
      description:
        "Reverse lookup: every filer whose 10-K or 10-Q names a given customer as a major customer (for example " +
        "walmart, amazon, mckesson, us-government, medicare, apple), highest share of revenue first, each with its " +
        "latest disclosed figure and up to 12 earlier ones. Only clear name matches are resolved; pass list_customers " +
        "true to see which customers can be looked up. Anonymous customers are never matched to a name. " +
        `${CUSTOMER_NOTE} ${KEY_NOTE}`,
      inputSchema: {
        customer: z.string().min(2).max(80).optional().describe("Customer name, slug or ticker, e.g. walmart, WMT, us-government"),
        list_customers: z.boolean().optional().describe("true: return the customers that can be looked up, with filer counts"),
        basis,
        min_pct: minPct,
      },
      annotations: { title: "Find Dependent Companies", ...READ_ONLY },
    },
    async ({ customer, list_customers, basis: b, min_pct }) => {
      if (list_customers) return yt("customers", { list: "true" });
      if (!customer) return fail("Pass customer (for example walmart or us-government), or list_customers: true.", { code: "bad_param" });
      return yt("customers", { customer, basis: b, min_pct });
    },
  );

  server.registerTool(
    "recent_customer_disclosures",
    {
      title: "Recent Customer Concentration Disclosures",
      description:
        "Major-customer rows from 10-K and 10-Q filings filed in the last N days (default 7, at most 30) or on one " +
        "filing day, newest filing first: filer, customer as written, percentage, basis, period and filing link. " +
        `${CUSTOMER_NOTE} ${KEY_NOTE}`,
      inputSchema: {
        days: z.number().int().min(1).max(30).optional().describe("Days back from today (UTC), default 7"),
        date: day.optional().describe("One filing day YYYY-MM-DD instead of days"),
        named_only: z.boolean().optional().describe("Only named customers"),
        basis,
        min_pct: minPct,
        limit: z.number().int().min(1).max(2000).optional().describe("Most rows returned, default 500"),
      },
      annotations: { title: "Recent Customer Disclosures", ...READ_ONLY },
    },
    async ({ days, date, named_only, basis: b, min_pct, limit }) =>
      yt("customers", { date, days: date ? undefined : days, named: named_only ? "true" : undefined, basis: b, min_pct, limit }),
  );

  server.registerTool(
    "get_capital_returns",
    {
      title: "Get Buybacks, Dividends and Dilution",
      description:
        "Per-quarter share counts and their year-on-year change, stock-based compensation, buybacks, dividends paid " +
        `and dividends per share from SEC XBRL, as first reported, each with its accession number. ${TKEY_NOTE}`,
      inputSchema: { ticker: ticker.describe("Ticker symbol, e.g. KO") },
      annotations: { title: "Get Capital Returns", ...READ_ONLY },
    },
    async ({ ticker: t }) => yt("capital", { ticker: t }),
  );

  server.registerTool(
    "get_risk_factor_changes",
    {
      title: "Get 10-K Risk-Factor Changes",
      description:
        "Item 1A risk-factor headings added, removed and reworded between a company's latest two Form 10-K filings, " +
        `quoted word for word, with both SEC links. ${TKEY_NOTE}`,
      inputSchema: { ticker: ticker.describe("Ticker symbol, e.g. META") },
      annotations: { title: "Get Risk-Factor Changes", ...READ_ONLY },
    },
    async ({ ticker: t }) => yt("risk", { ticker: t }),
  );

  server.registerTool(
    "get_datacenter_projects",
    {
      title: "Get US Data Center Projects",
      description:
        "US data center projects named in a primary record (county or city record, state agency, utility-commission " +
        "filing, court record, company release or SEC filing; news alone never adds one), filtered by state, county or " +
        "city, company, ticker or status. Each field carries a check tier and its sources; announced MW has a stated " +
        "basis (IT vs utility load). Free, no key; at most 25 per call. Source: VibeWright.",
      inputSchema: {
        state: usState.optional(),
        county: z.string().max(60).optional().describe("County or city name, e.g. Loudoun"),
        company: z.string().max(60).optional().describe("Developer, owner, operator or tenant name"),
        ticker: z.string().max(10).optional().describe("Stock ticker of a named company, e.g. AMZN"),
        status: z.string().max(30).optional().describe("One of: proposed, approved, under_construction, operating, paused, withdrawn, blocked, unconfirmed"),
        limit: z.number().int().min(1).max(25).optional(),
      },
      annotations: { title: "Get Data Center Projects", ...READ_ONLY },
    },
    async (a) => vw("mcp-dc-projects", a),
  );

  server.registerTool(
    "get_large_load_rules",
    {
      title: "Get Large-Load Tariff Rules",
      description:
        "Utility large-load (data center) tariffs, settlements, commission rules and statutes by state or utility: MW " +
        "threshold, minimum demand charge, contract term, ramp, exit fee, collateral and cost responsibility, each with " +
        "its check tier and the official sources (commission dockets, tariff sheets). Free, no key; at most 25 per call. " +
        "Source: VibeWright.",
      inputSchema: {
        state: usState.optional(),
        utility: z.string().max(60).optional().describe("Utility or commission name, e.g. Dominion"),
        status: z.string().max(30).optional().describe("e.g. pending, approved, approved_modified, enacted"),
        include_general: z.boolean().optional().describe("Also return general large-customer rows"),
        limit: z.number().int().min(1).max(25).optional(),
      },
      annotations: { title: "Get Large-Load Rules", ...READ_ONLY },
    },
    async (a) => vw("mcp-dc-large-load", a),
  );

  server.registerTool(
    "get_upcoming_hearings",
    {
      title: "Get Upcoming Data Center Hearings",
      description:
        "Scheduled public hearings, votes and commission conferences on US data centers (county and city boards, " +
        "planning commissions, utility commissions, state agencies) from official agendas, legal notices and docket " +
        "calendars, with how to comment where the body says so. Free, no key. Source: VibeWright.",
      inputSchema: {
        state: usState.optional(),
        days_ahead: z.number().int().min(1).max(60).optional().describe("Window in days, default 30"),
        limit: z.number().int().min(1).max(25).optional(),
      },
      annotations: { title: "Get Upcoming Hearings", ...READ_ONLY },
    },
    async (a) => vw("mcp-dc-hearings", a),
  );

  server.registerTool(
    "get_data_status",
    {
      title: "Get Data Status",
      description:
        "Data freshness (latest filing day and update time), whether an API key is configured (the key itself is never " +
        "shown), what works without one, and where to get a free key or top up credits. Uses no credits.",
      inputSchema: {},
      annotations: { title: "Get Data Status", ...READ_ONLY },
    },
    async () => dataStatus(deps),
  );

  return server;
}

export { fail };
