# US Data Center Tracker: projects, large-load tariffs and hearings from public records

Get US data center projects named in public records, the utility large-load tariff rules that set what data centers pay
for power, and the hearings, votes and commission conferences coming up. Every row links to its official source and
says how well it was checked. Filter by state, county, company or stock ticker, then export as JSON, CSV or Excel, or
send the rows to Google Sheets, a webhook or your own code.

**No API key needed.** The default input, the 5-row national sample, is free.

The data comes from the VibeWright data center tracker: https://vibe-wright.com/datacenters

## What it costs

| Row | Price |
|---|---|
| Data center project | **US$1.00** |
| Large-load tariff rule | **US$1.00** |
| Upcoming hearing | **US$0.25** |
| The 5-row national sample | Free |

You pay only for rows written to your dataset. A run never writes more than **Max rows** (default 25, at most 250),
and Apify's **Max cost per run** setting stops it earlier if you set one. Apify bills the run's platform usage to your
Apify account as usual.

**For whole tables, the files are cheaper.** The Snapshot (all 19 tables as CSV.gz and Parquet, US$149 one time) and the Policy & Tariff
Feed (US$499 a year, with a weekly changes email) are at https://vibe-wright.com/datacenters/download. This Actor is
for lookups: one county, one company, one utility, the hearings this month.

## What you get

| Data set | One row per | `kind` |
|---|---|---|
| Projects | Data center project that a primary record names: county or city record, state agency or incentive list, utility-commission filing, court record, company release or SEC filing | `project` |
| Tariff rules | Utility large-load tariff, settlement, commission rule or statute: MW threshold, minimum demand charge, contract term, ramp, exit fee, collateral, cost responsibility | `tariff-rule` |
| Hearings | Scheduled public hearing, vote or commission conference on data centers, from official agendas, legal notices and docket calendars, in the next 60 days | `hearing` |
| Sample | One of the 5 public rows at https://vibe-wright.com/datacenter-sample/national | `sample` |

Coverage in the 2026-11-28 release: 198 projects in 30 states, and 86 large-load rule rows in 33 states (81 of them
about data centers and other large loads; the rest are general large-customer rules, returned only when you ask).

Every row has `source_url`, the official record it comes from. Projects also carry the companies a record names (with
their tickers), status, announced MW with its basis, and each field with its own tier and sources. Tariff rules carry
each term with its tier and up to 4 official sources. Hearings carry the agenda or notice link and how to comment where
the body says so.

## Check tiers

- **verified**: two independent primary publishers agree, and at least one agreeing record was matched by machine.
- **checked**: one primary source states it and nothing held contradicts it (never called verified).
- **withheld**: news only, two primary sources disagree, or the fetched page shows neither the quote nor the value.
  A withheld value is left empty, never guessed.
- **records differ**: primary records give different values over time; every value is shown, none is picked.

News is never the source. Private individuals are never named. Announced MW figures have different bases (IT load,
utility or interconnection load, leased capacity), so never add them across bases. Method:
https://vibe-wright.com/datacenters/method

Public records only: no prediction, no risk score and no view on whether any project should go ahead.

## Example

Input (Microsoft projects in Virginia):

```json
{ "dataset": "projects", "state": "VA", "ticker": "MSFT", "maxRows": 10 }
```

Input (large-load rules of one utility):

```json
{ "dataset": "tariffs", "state": "OH", "utility": "AEP" }
```

Output row (the free sample, from the live file on 2026-11-29):

```json
{
  "kind": "sample",
  "record_type": "policy action (local moratorium)",
  "state": "VA",
  "body_or_utility": "Loudoun County",
  "title": "Pause on legislative data center and electrical substation applications",
  "date": "2026-11-17",
  "status": "adopted",
  "source_url": "https://www.loudoun.gov/m/newsflash/Home/Detail/10993",
  "page": "https://vibe-wright.com/datacenters",
  "sample": true
}
```

The run's key-value store holds `ATTRIBUTION`: the citation line, the tier labels, coverage and the release date.

## Terms and citing

Cite "VibeWright data center tracker" with the page URL given on each row. Check a figure against the primary record
it links to before relying on it. Reselling the raw rows as a data set is not included.

If you think a row is wrong, tell me at ross@vibe-wright.com and I'll fix it.
