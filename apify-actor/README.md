# SEC Earnings Results: revenue, EPS and net income with the filing link

Get quarterly revenue, net income and diluted EPS as each company reported them in its own SEC results filing (Form
8-K Item 2.02, or Form 6-K for a foreign filer). Every row links to that filing on SEC.gov. You can also get outlook
changes, Form 8-K officer and debt events, buybacks and dilution, 10-K risk-factor changes, the 13F holders of a
ticker, Schedule 13D/13G big-holder filings, Form 144 notices of proposed sales and Form 4 officer and director
filings, all read from SEC EDGAR. Export the rows as JSON, CSV or Excel, or send them to Google Sheets, a webhook or your own code.

**No API key needed.** Pick a data set, type the tickers and run. The default input, the NVDA company sample, is free.

Educational data, not investment advice. No analyst estimates, no forecasts, no share prices.

## What it costs

| What | Price |
|---|---|
| Each data row (one company-quarter, result, outlook row, event, holder, risk-factor change, 13D/13G filing, Form 144 notice, late-filing notice or Form 4 line) | **US$0.02** (US$20 per 1,000 rows) |
| Free samples (NVDA, WMT, TJX, HD, TGT; the first 3 results or outlook rows of the latest day) and the status check | Free |

You pay only for rows written to your dataset. A run never writes more than **Max rows** (default 100, at most 1,000),
and Apify's **Max cost per run** setting stops it earlier if you set one. Apify bills the run's platform usage to your
Apify account as usual; it is a small Node.js process making a few HTTP calls.

## What you get

| Data set | One row per | `kind` |
|---|---|---|
| Company | Latest results releases, plus each of the newest 8 quarters as first reported | `release`, `history`, `history_ext` |
| Results | Result filed on one day (last 90 days) | `result` |
| Outlook changes | Outlook figure next to the same figure in the previous release, with both quotes and both filing links (last 90 days) | `outlook` |
| Events | Form 8-K Item 5.02, 2.03 or 2.04 filing (last 90 days) | `event` |
| Capital | Quarter of buybacks, dividends, stock-based pay and share-count change (newest 8) | `capital` |
| Risk | Risk-factor heading added, removed or reworded between the last two 10-K filings | `risk_added`, `risk_removed`, `risk_reworded` |
| 13F holders | Tracked manager reporting the ticker, or no longer reporting it | `holder`, `holder_gone` |
| Capex board | Company and quarter on the AI spenders board (newest 8) | `capex` |
| Scorecard | Reported figure vs the company's own outlook for that quarter | `score` |
| Stakes | Schedule 13D or 13G (or amendment), Form 144 notice of a proposed sale, or NT 10-K / NT 10-Q late-filing notice, filed about the company in the last 365 days | `stake_filing`, `proposed_sale_notice`, `late_filing_notice` |
| Insiders | One line of a Form 4 or 4/A filed by an officer, director or 10% owner of the company in the last 365 days (non-derivative lines) | `form4_row` |
| Samples, status | The live samples (`sample: true`) and data freshness | as above, `status` |

Every result row has `source_url`, the SEC.gov link to the document the figures were read from, and the SEC accession
number. The attribution note is saved once per run in the run's key-value store as `ATTRIBUTION`.

## Stakes and insiders

Both come from SEC EDGAR filings in which the company is the subject or issuer, filed in the last 365 days and refreshed
nightly. Every row carries the SEC accession number and `filing_url`.

- **Schedules 13D and 13G** (`stake_filing`): filer, event date, class, percent of class and shares as reported on the
  cover page, every reporting person, and for a 13D the start of the Item 4 purpose. Older text filings (SC 13D, SC 13G)
  carry the filer only; percent and shares are left empty, never guessed. An amendment at 0% usually means the holder
  fell below 5%.
- **Form 144** (`proposed_sale_notice`): a notice of a **proposed** sale of restricted or control shares by an officer,
  director or other affiliate. It is not a record of a completed sale. Shares and market value are as reported by the
  filer.
- **Late-filing notices** (`late_filing_notice`): Form 12b-25 notices NT 10-K, NT 10-Q and NT 20-F.
- **Form 4** (`form4_row`): one row per non-derivative line: who filed, role, transaction date, SEC transaction code and
  label (purchase, sale, grant, tax payment, exercise, gift...), shares, price, value, shares owned after, direct or
  indirect, and the Rule 10b5-1 plan flag from the filing.

The per-ticker counts for the last 90 and 365 days (and, for stakes, each filer's latest stake) are saved free in the
run's key-value store as `SUMMARY`; you pay only for the filing rows. A busy ticker can have about 100 Form 4 lines a
year, so set **Max rows** to what you want to spend.

## How the figures are checked

A figure is published only when the release's financial table agrees with a second source: the release's own text,
or the figures the company filed with the SEC for this quarter and the year-ago quarter. Otherwise it is withheld.
**A withheld figure is left out of the row, never filled with zero.** When the company's 10-Q arrives, the figure is
checked again: `*_matches_10q: true` means the 10-Q carries the same number; `false` means not checked yet or no 10-Q
exists, never that it differs, because a figure the 10-Q contradicts is withheld.

Published and withheld counts, recounted on every site build: https://yieldterminalpro.com/accuracy

## Example

Input (two companies, 4 quarters each):

```json
{ "endpoint": "company", "tickers": ["NVDA", "AAPL"], "historyQuarters": 4, "maxRows": 50 }
```

Output rows (trimmed; from the live NVDA sample on 2026-11-29). A results release:

```json
{
  "kind": "release",
  "ticker": "NVDA",
  "company": "NVIDIA CORP",
  "cik": 1045810,
  "form": "8-K",
  "filed": "2026-11-17",
  "source_url": "https://www.sec.gov/Archives/edgar/data/1045810/000104581026000088/q3fy27pr.htm",
  "accession": "0001045810-26-000088",
  "revenue_text": "$115.84 billion (+103% vs $57.01 billion a year earlier)",
  "revenue_value": 115844000000,
  "revenue_currency": "USD",
  "eps_text": "$2.70 (vs $1.30 a year earlier)",
  "eps_value": 2.7
}
```

Net income was withheld for this release, so its fields are absent: the row does not say zero. A history quarter, with
the accession number of the filing each value came from:

```json
{
  "kind": "history",
  "ticker": "NVDA",
  "period_end": "2026-07-26",
  "fiscal_year": 2027,
  "fiscal_period": "Q2",
  "revenue": { "v": 96221000000, "u": "USD", "a": "0001045810-26-000075" },
  "net_income": { "v": 59688000000, "u": "USD", "a": "0001045810-26-000075" },
  "eps": { "v": 2.46, "u": "USD/shares", "a": "0001045810-26-000075" }
}
```

## Limits per run, and where bulk data is

This Actor is for lookups and recent filings. To keep runs small, each run is limited to:

- at most **1,000 rows** and **50 tickers**;
- the newest **8 quarters** of history per company (company, capital, capex);
- filings in the **last 365 days** (stakes and insiders);
- filing days in the **last 90 days** (results, outlook and events, by day or by ticker).

For bulk data, use the files at **https://yieldterminalpro.com/dataset**: a free CSV of the results, the archive (up to
20 quarters per company of first-reported figures, from US$49 one time) and the point-in-time dataset for back-tests
(acceptance timestamps, source text and withheld reasons, CSV and Parquet, from US$149 one time). For an API with your
own key, see **https://yieldterminalpro.com/earnings-api**.

Not offered here: chart levels (they are computed from market prices) and the Pro update and archive feeds.

## Input

- **Data set**: pick one from the list.
- **Tickers**: company, 13F, stakes, insiders, capex and outlook make one call per ticker; capital, risk and events send up to 25 tickers
  in one call.
- **Max rows**, **History quarters**: the run stops at Max rows; history keeps the newest quarters.
- **Filing day**, **From/To**, **8-K item**, **Scorecard season**: used only by the data sets named in each field.

## When a run stops

- A ticker with no data (404) or outside what the Actor offers (403) is skipped; the other tickers still run.
- A filing day more than 90 days ago stops the run before anything is charged, with a link to the dataset.
- If the data connection is down, the run says so and charges nothing. The free samples keep working.

## Changes

- 2026-11-30: stakes (13D/13G, Form 144, NT notices) and insiders (Form 4) data sets, same US$0.02 per row.
- 2026-11-29: no API key needed; pay per row.

## Terms

You may use the rows for your own research and in your own products and reports, with a visible credit reading
"Data: YieldTerminal Pro" (plain text, or a link to https://yieldterminalpro.com) wherever the data appears. Reselling
the raw rows as a data set, or training a model on them, is not included. Full terms: https://yieldterminalpro.com/terms

## Other ways in

- Bulk files: https://yieldterminalpro.com/dataset
- API with your own key (free key, credit pack or plans): https://yieldterminalpro.com/earnings-api
- Python: `pip install yieldterminal`. Node: `npm install yieldterminal`.
- MCP connector for Claude and other AI assistants: https://yieldterminalpro.com/connector

If you have a question, or think a figure is wrong, email me at yieldterminalpro@gmail.com.
