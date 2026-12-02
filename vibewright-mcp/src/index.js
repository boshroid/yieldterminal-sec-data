// vibewright-mcp: an MCP server (stdio) for VibeWright's public-records data: US data center projects, large-load
// tariffs and hearings, utility rate cards, contractor licences, nonprofits, H-1B wages, local business counts and
// GPU power cost, and supplier exposure to 8-K distress filings. MIT licensed. The data stays behind VibeWright's functions; this is only the access layer.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { VERSION, MAX_ROWS, callVibeWright, serverInfo, fail } from "./api.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const FREE = `Free, no key; at most ${MAX_ROWS} rows per call. Every reply carries the source page, the as-of date and where the paid files are.`;

const usState = z.string().min(2).max(30).describe("US state: 2-letter code (VA) or full name (Virginia)");
const region = z.string().min(2).max(30).describe("US state or Canadian province: 2-letter code (WA, ON) or full name");
const limit = (dflt) => z.number().int().min(1).max(MAX_ROWS).optional().describe(`Maximum rows, 1 to ${MAX_ROWS}. Default ${dflt}.`);
const text = (max, d) => z.string().min(1).max(max).describe(d);

/** @param {{ fetchImpl?: typeof fetch, env?: object }} [deps] injectable for tests */
export function createServer(deps = {}) {
  const server = new McpServer({ name: "vibewright-mcp", version: VERSION });
  const vw = (fn, dataset) => async (a) => callVibeWright(fn, dataset, a, deps);
  const tool = (name, title, description, inputSchema, handler) =>
    server.registerTool(name, { title, description, inputSchema, annotations: { title, ...READ_ONLY } }, handler);

  tool(
    "get_datacenter_projects",
    "Get US Data Center Projects",
    "US data center projects named in a primary record (county or city record, state agency or incentive list, " +
      "utility-commission filing, court record, company release or SEC filing; news alone never adds one), filtered by " +
      "state, county or city, company, ticker or status. Each project gives the companies and their roles as the record " +
      "states them, status with its as-of date and tier (verified = two independent primary publishers agree; checked = " +
      "one primary source), announced MW with its basis (IT vs utility load; never add across bases), the next hearing " +
      `and the primary source. The tracker is weighted to large and contested projects, not a census. ${FREE}`,
    {
      state: usState.optional(),
      county: text(60, "County or city name, e.g. Loudoun").optional(),
      company: text(60, "Developer, owner, operator or tenant name, e.g. QTS").optional(),
      ticker: text(10, "Stock ticker of a named company, e.g. AMZN").optional(),
      status: z
        .enum(["proposed", "approved", "under_construction", "operating", "paused", "withdrawn", "blocked", "unconfirmed"])
        .optional()
        .describe("Current status"),
      limit: limit(15),
    },
    vw("mcp-dc-projects", "datacenters"),
  );

  tool(
    "get_large_load_rules",
    "Get Large-Load Tariff Rules",
    "Utility large-load (data center) tariffs, settlements, commission rules and statutes by state or utility: MW " +
      "threshold, minimum demand charge, contract term, ramp, exit fee, collateral and cost responsibility, each term with " +
      "its tier as the commission or utility document states it, the status and date, and the official sources (dockets, " +
      `tariff sheets). ${FREE}`,
    {
      state: usState.optional(),
      utility: text(60, "Utility or commission name, e.g. Dominion, AEP Ohio").optional(),
      status: z.enum(["approved", "approved_modified", "pending", "enacted", "rejected"]).optional().describe("Status of the rule"),
      include_general: z.boolean().optional().describe("Also return general large-customer, blockchain and chip-plant rows"),
      limit: limit(10),
    },
    vw("mcp-dc-large-load", "tariffs"),
  );

  tool(
    "get_upcoming_hearings",
    "Get Upcoming Data Center Hearings",
    "Scheduled public hearings, votes and commission conferences on US data centers (county boards, city councils, " +
      "planning commissions, utility commissions, state agencies) from official agendas, legal notices and docket " +
      "calendars: date and local time, the body, what is decided, the project, the agenda link and how to comment where " +
      `the body says. Check the agenda before attending; dates change. ${FREE}`,
    {
      state: usState.optional(),
      days_ahead: z.number().int().min(1).max(60).optional().describe("Window in days, 1 to 60. Default 30."),
      limit: limit(25),
    },
    vw("mcp-dc-hearings", "datacenters"),
  );

  tool(
    "get_utility_rates",
    "Get Electric Utility Rate Cards",
    "Checked electric utility rate cards for about 2,800 US utilities: the current default residential, commercial and " +
      "industrial tariff (fixed charge in $/month, tier-1 rate, tiers, TOU and demand flags), bills worked out at 500 and " +
      "1,000 kWh, the EIA-861 2025 average price, the tariff document and rate-database links, flags where the record may " +
      "be wrong or stale, counties served and linked large-load rules. Pass eiaid for one utility in detail, utility (part " +
      "of a name, optionally with state) to find utilities, or state alone for that state's utilities and median bill. " +
      `Rates come from public tariffs and may lag: check the linked tariff before quoting a customer. ${FREE}`,
    {
      eiaid: z.number().int().positive().optional().describe("EIA utility id, e.g. 5416 (Duke Energy Carolinas)"),
      utility: text(80, 'Part of the utility name, e.g. "georgia power"').optional(),
      state: usState.optional(),
      limit: limit(10),
    },
    vw("mcp-utility-rates", "utility_rates"),
  );

  tool(
    "get_contractor_license",
    "Get Contractor Licence (Business Entities)",
    "Contractor licences held by business entities (corporations, LLCs, partnerships, LLPs, joint ventures, " +
      "associations) from the state board's open data: status, classes, issue and expiry dates, city, bond (surety, " +
      "amount, dates), liability insurance and workers' comp as the board file states them, and flags such as a lapsed " +
      "bond or insurance ending within 30 days. Sole owners are never included, so a missing name does not mean " +
      "unlicensed. Washington (L&I) is live; California and Texas are coming soon. Pass license for one licence, name " +
      "(optionally with city) to search, or no arguments for the state summary. Verify with the state board before " +
      `hiring; this is not an official verification. ${FREE}`,
    {
      license: text(30, "State licence number as the board shows it (Washington L&I format, 12 characters)").optional(),
      name: text(80, "Part of the business name").optional(),
      city: text(40, "City as filed, e.g. Spokane").optional(),
      state: usState.optional().describe("US state; default WA (the only live state today)"),
      limit: limit(10),
    },
    vw("mcp-contractors", "contractors"),
  );

  tool(
    "search_nonprofits",
    "Search Nonprofits",
    "Find US nonprofits (IRS Form 990), US private foundations (990-PF) and Canadian registered charities (CRA T3010) " +
      "by name, state or province, and city: the 5,000 largest US nonprofits, 3,000 largest US foundations and 3,000 " +
      "largest Canadian charities. Each row has its EIN or CRA business number, latest revenue with its tier (verified, " +
      `checked or withheld), total assets, grants paid and the page to cite. Then call get_nonprofit. ${FREE}`,
    {
      name: text(80, 'Part of the name, e.g. "red cross"').optional(),
      state: region.optional(),
      city: text(60, "City as filed, e.g. Seattle").optional(),
      kind: z.enum(["us_charity", "us_foundation", "ca_charity"]).optional().describe("Only one type of organisation"),
      limit: limit(10),
    },
    async (a) => {
      if (!a.name && !a.state && !a.city) return fail("Pass at least one of name, state or city.", { code: "bad_args" });
      return callVibeWright("mcp-search-nonprofits", "nonprofits", a, deps);
    },
  );

  tool(
    "get_nonprofit",
    "Get Nonprofit",
    "One organisation by US EIN (12-3456789) or Canadian business number (123456789RR0001): identity and IRS status, " +
      "revenue, contributions, expenses, salaries and net assets for up to three filing years, each figure with its tier " +
      "and the filing it was read from; top grants paid, top funders, officer pay that matches Schedule J and revisions " +
      `where a later filing shows a different value. Canadian directors are never named. ${FREE}`,
    { id: text(30, "US EIN or CRA business number with its RR account") },
    vw("mcp-get-nonprofit", "nonprofits"),
  );

  tool(
    "get_wages",
    "Get H-1B Offered Wages",
    "Offered wages on certified H-1B, H-1B1 and E-3 Labor Condition Applications (US Department of Labor, FY2024 to " +
      "FY2026) by employer (name or FEIN) for the 3,000 employers with the most certified applications, or by occupation " +
      "(title or SOC / NOC code) with an optional US state or Canadian province (Canada: Job Bank 2026 wages and positive " +
      "LMIA counts). Figures are the wage the employer stated it would pay, not what anyone was paid; counts are " +
      `applications, not people. At most 10 employers per call. ${FREE}`,
    {
      employer: text(80, 'Employer name, e.g. "microsoft"').optional(),
      fein: text(20, "Employer FEIN as filed, e.g. 91-1144442").optional(),
      occupation: text(80, 'Occupation title or code, e.g. "software developers", 15-1252').optional(),
      state: region.optional().describe("US state or Canadian province (with occupation only)"),
      limit: limit(10),
    },
    async (a) => {
      if (!a.employer && !a.fein && !a.occupation) return fail("Pass employer, fein or occupation.", { code: "bad_args" });
      return callVibeWright("mcp-wages", "wages", a, deps);
    },
  );

  tool(
    "get_local_business",
    "Get Local Business Counts",
    "How many businesses of a kind there are in a place: establishments with paid staff (Census County Business Patterns " +
      "2023, checked against BLS QCEW), employees, payroll, growth 2018 to 2023, residents per business, income and SBA " +
      "7(a) loan charge-off rates, for 40 Main Street industries (car washes, coffee shops, dental offices, laundromats, " +
      "gyms and more) in the 100 most populous US counties, plus Canadian province counts. Pass county + state + industry " +
      "for one cell, county + state for that county's industries, industry + state, industry alone, or a province. " +
      `Not advice on whether to open, buy or finance a business. ${FREE}`,
    {
      county: text(60, 'US county, e.g. "Maricopa" (needs state)').optional(),
      state: region.optional(),
      industry: text(80, 'Industry in plain words or NAICS, e.g. "car wash", 621210').optional(),
      limit: limit(25),
    },
    vw("mcp-local-business", "business"),
  );

  tool(
    "get_gpu_power_cost",
    "Get GPU Electricity Cost",
    "What one or more GPUs cost in electricity to run, by US ZIP code or state, with the same data and arithmetic as " +
      "VibeWright's free calculator: rated board power from NVIDIA, AMD and Intel spec pages and the ZIP's utility 2025 " +
      "average price (EIA-861) or the state's latest monthly average. Returns watts at the wall, kWh and cost per day, " +
      `month and year, the formula and caveats. Call with no gpus to list the card ids. ${FREE}`,
    {
      zip: z.string().regex(/^\d{5}$/, "5-digit US ZIP").optional().describe("5-digit US ZIP code"),
      state: usState.optional(),
      gpus: z
        .array(z.object({ gpu: z.string().min(1).max(40), count: z.number().int().min(1).max(10000).optional() }))
        .max(10)
        .optional()
        .describe('Cards and counts, e.g. [{"gpu":"rtx-4090","count":2}]'),
      hours_per_day: z.number().min(0).max(24).optional().describe("Hours a day at that load. Default 8."),
      load_pct: z.number().min(0).max(100).optional().describe("Average load as % of rated power. Default 80."),
      other_watts: z.number().min(0).max(100000).optional().describe("Rest of the system in watts. Default 100."),
      psu_efficiency_pct: z.number().min(50).max(100).optional().describe("Power supply efficiency. Default 90."),
      price_cents_per_kwh: z.number().min(0).max(200).optional().describe("Your own price from your bill, cents per kWh"),
    },
    vw("mcp-gpu-power-cost", "gpu_power"),
  );

  const item = z.enum(["1.02", "1.03", "1.05", "4.01", "4.02"]);
  const EXPOSURE =
    "Each link quotes the supplier's own 10-K/10-Q (the sentence or the XBRL fact), gives the share, period and filing URL, and " +
    "shows how the customer name was matched to an SEC filer with a confidence score; matches under 0.80 are held back and only " +
    "counted. Public filings only; not investment or credit advice; a missing supplier is not evidence of no exposure (below " +
    `10% nothing has to be disclosed). ${FREE}`;

  tool(
    "get_exposure",
    "Get Supplier Exposure to a Company",
    "Which SEC filers name a company as a major customer (10%+ of revenue or receivables) in their latest 10-K or 10-Q (periods " +
      "in the last 24 months, with earlier disclosures listed separately; every line passed a rule check and a read of the filing), plus " +
      "the company's distress-type 8-K filings since Sep 2023 (Items 1.02, 1.03, 1.05, 4.01, 4.02) with how many suppliers " +
      `were exposed each time. Pass company (name), ticker or cik. ${EXPOSURE}`,
    {
      company: text(80, 'Company name, e.g. "Cencora"').optional(),
      ticker: text(10, "Ticker, e.g. UNH").optional(),
      cik: z.number().int().min(1).max(99999999).optional().describe("SEC CIK, e.g. 731766"),
      limit: limit(10),
    },
    async (a) => {
      if (!a.company && !a.ticker && !a.cik) return fail("Pass company, ticker or cik.", { code: "bad_args" });
      return callVibeWright("mcp-exposure", "exposure", { mode: "company", ...a }, deps);
    },
  );

  tool(
    "get_major_customers",
    "Get the Major Customers a Company Names",
    "The customers a company itself names as 10% or more of its revenue or receivables in its 10-K and 10-Q filings: the " +
      "share, the period, the filing and the quoted sentence or XBRL fact. customers = periods that ended in the last 24 months; " +
      "earlier = older disclosures, or ones a later annual report no longer repeats. Only customers that are SEC filers are " +
      "listed, and only lines that passed a rule check and a read of the filing text. Each line says what the filer wrote for " +
      `that period, not what is true today. Pass company (name), ticker or cik. ${EXPOSURE}`,
    {
      company: text(80, 'Company name, e.g. "Symbotic"').optional(),
      ticker: text(10, "Ticker, e.g. SYM").optional(),
      cik: z.number().int().min(1).max(99999999).optional().describe("SEC CIK, e.g. 1837240"),
      limit: limit(10),
    },
    async (a) => {
      if (!a.company && !a.ticker && !a.cik) return fail("Pass company, ticker or cik.", { code: "bad_args" });
      return callVibeWright("mcp-exposure", "exposure", { mode: "supplier", ...a }, deps);
    },
  );

  tool(
    "recent_exposure_events",
    "Get Recent Supplier Exposure Events",
    "The latest exposure events, newest first: a public company filed a Form 8-K under Item 1.02 (material agreement " +
      "terminated), 1.03 (bankruptcy), 1.05 (cyber incident), 4.01 (auditor change) or 4.02 (non-reliance), and other SEC filers " +
      "had named it as a 10%+ customer before the filing. Each event quotes the 8-K item and lists the exposed suppliers and the " +
      "second-degree filers that depend on them. Routine 1.02 filings (credit facility, merger or plan agreements) are left " +
      `out unless include_routine is true. They are rare: about a dozen substantive ones from Sep 2023 to Nov 2026. ${EXPOSURE}`,
    {
      type: z
        .enum(["distress", "leadership", "customer_loss", "all"])
        .optional()
        .describe(
          "distress (default): the 8-K items above. leadership: an 8-K 5.02 CEO/CFO change at a company other filers name as a " +
            "major customer (a leadership change, not a distress signal). customer_loss: a supplier's own 8-K says a major customer " +
            "ended, cut back or did not renew (keyword match; read the quote). all: every type.",
        ),
      days: z.number().int().min(1).max(1200).optional().describe("Look back this many days, 1 to 1200. Default 90."),
      item: item.optional().describe("Only this 8-K item"),
      include_routine: z.boolean().optional().describe("Also return routine 1.02 filings (credit facility, merger, plan)"),
      limit: limit(10),
    },
    async (a) => callVibeWright("mcp-exposure", "exposure", { mode: "events", ...a }, deps),
  );

  tool(
    "get_server_info",
    "Get Server Info",
    "What this server covers: the datasets and their sources, the row cap, whether VIBEWRIGHT_API_KEY is set (the key " +
      "itself is never shown; it is reserved for paid bulk access later), and where the paid files are. No network call.",
    {},
    async () => serverInfo(deps.env || process.env),
  );

  return server;
}

export { fail };
