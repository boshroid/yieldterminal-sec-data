// US Data Center Tracker (2026-11-29): data center projects, large-load tariff rules and upcoming hearings from public
// records, from the VibeWright data center tracker (https://vibe-wright.com/datacenters), into an Apify dataset.
// The Actor reads the data with the owner's secret (env var VW_DATA_KEY, set as a secret in the Apify console) and charges
// per row through Apify's pay-per-event pricing. The free sample (the same 5 public rows as
// https://vibe-wright.com/datacenter-sample/national) needs no secret, so the default input always runs.
import { Actor, log } from 'apify';

const FEED = 'https://vibe-wright.com/api/apps/6aa29a276bf632c3165b3331/functions/dc-actor-data';
const SAMPLE_CSV = 'https://vibe-wright.com/data/samples/dc-sample-national.csv';
const SAMPLE_PAGE = 'https://vibe-wright.com/datacenter-sample/national';
const UA = 'vibewright-apify-datacenters/0.1';
const BULK = 'Whole tables: https://vibe-wright.com/datacenters/download (Snapshot US$149 one time; Policy & Tariff Feed US$499 a year).';

const EVENTS = { projects: 'project-row', tariffs: 'tariff-rule-row', hearings: 'hearing-row' };
const MAX_ROWS = 250; // rows per run
const DEFAULT_ROWS = 25;
const PAGE = 100;

const STATUSES = ['proposed', 'approved', 'under_construction', 'operating', 'paused', 'withdrawn', 'blocked', 'unconfirmed'];

let secret = '';
const redact = (text) => {
    const s = String(text ?? '');
    return secret ? s.split(secret).join('[secret]') : s;
};

// Small CSV reader for the public sample file (quoted fields, commas and doubled quotes inside quotes).
function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false;
            else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i += 1;
            row.push(cell); cell = '';
            if (row.some((c) => c !== '')) rows.push(row);
            row = [];
        } else cell += ch;
    }
    row.push(cell);
    if (row.some((c) => c !== '')) rows.push(row);
    const [head, ...body] = rows;
    return body.map((r) => Object.fromEntries(head.map((h, j) => [h.trim(), (r[j] ?? '').trim()])));
}

async function getText(url, init = {}) {
    let res;
    try {
        res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    } catch (err) {
        throw new Error(`Could not reach vibe-wright.com: ${redact(err?.message || err)}`);
    }
    return { res, text: await res.text() };
}

async function feed(params) {
    const { res, text } = await getText(FEED, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA, 'x-vw-data-key': secret },
        body: JSON.stringify(params),
    });
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (res.status === 401) throw new Error('The data connection is not set up yet (401). The free sample still runs; nothing was charged for this call.');
    if (!res.ok) throw new Error(`The tracker answered ${res.status}: ${redact(body?.error || text.slice(0, 200))}`);
    if (!body || !Array.isArray(body.rows)) throw new Error('The tracker returned an answer that is not the expected JSON.');
    return body;
}

await Actor.init();
let pushed = 0;
let charged = 0;

try {
    const input = (await Actor.getInput()) || {};
    let dataset = String(input.dataset || 'sample');
    secret = String(process.env.VW_DATA_KEY || '').trim();
    const maxRows = Math.min(MAX_ROWS, Math.max(1, parseInt(input.maxRows, 10) || DEFAULT_ROWS));
    const notes = [];

    if (dataset !== 'sample' && !EVENTS[dataset]) throw new Error(`Unknown data set "${dataset}". Use projects, tariffs, hearings or sample.`);
    if (dataset !== 'sample' && !secret) {
        const msg = 'The paid data connection is not set up yet, so this run returns the free 5-row national sample instead. Nothing is charged.';
        log.warning(msg);
        notes.push(msg);
        dataset = 'sample';
    }

    if (dataset === 'sample') {
        const { res, text } = await getText(SAMPLE_CSV, { headers: { 'User-Agent': UA } });
        if (!res.ok) throw new Error(`The sample file answered ${res.status}.`);
        const rows = parseCsv(text).slice(0, 5).map((r) => ({
            kind: 'sample',
            record_type: r.record_type,
            state: r.state,
            body_or_utility: r.body_or_utility,
            title: r.title,
            date: r.date,
            status: r.status,
            source_url: r.source_url,
            page: r.more_on_vibewright,
            sample: true,
        }));
        await Actor.pushData(rows); // free
        pushed = rows.length;
        await Actor.setValue('ATTRIBUTION', { attribution: 'Data: VibeWright data center tracker (vibe-wright.com/datacenters)', sample_page: SAMPLE_PAGE });
    } else {
        const status = input.status ? String(input.status).trim().toLowerCase() : undefined;
        if (dataset === 'projects' && status && !STATUSES.includes(status)) throw new Error(`Status must be one of: ${STATUSES.join(', ')}.`);
        const filters = dataset === 'projects'
            ? { state: input.state, county: input.county, company: input.company, ticker: input.ticker, status }
            : dataset === 'tariffs'
                ? { state: input.state, utility: input.utility, include_general: input.includeGeneral === true }
                : { state: input.state, days_ahead: input.daysAhead || 60 };
        for (const k of Object.keys(filters)) if (filters[k] === undefined || filters[k] === '') delete filters[k];
        log.info(`Data set: ${dataset}; filters: ${JSON.stringify(filters)}; up to ${maxRows} rows.`);

        const event = EVENTS[dataset];
        let offset = 0;
        let attributionSaved = false;
        for (;;) {
            const page = await feed({ dataset, ...filters, offset, limit: Math.min(PAGE, maxRows - pushed) });
            if (!attributionSaved) {
                await Actor.setValue('ATTRIBUTION', compactObj({
                    attribution: 'Data: VibeWright data center tracker (vibe-wright.com/datacenters)',
                    cite: page.cite, rule: page.rule, tier_labels: page.tier_labels, method: page.method,
                    coverage: page.coverage, mw_note: page.mw_note, release: page.release, window: page.window,
                }));
                attributionSaved = true;
                log.info(`${page.count_matching} row(s) match.`);
            }
            const rows = page.rows.map((r) => ({ kind: event.replace(/-row$/, ''), ...r }));
            if (!rows.length) break;
            // One event per row. Apify trims the push to the run's spending limit and reports it.
            const r = await Actor.pushData(rows, event);
            const n = r && Number.isFinite(r.chargedCount) ? r.chargedCount : 0;
            charged += n;
            pushed += r && r.eventChargeLimitReached ? n : rows.length;
            if (r && r.eventChargeLimitReached) { notes.push('Stopped at the run\'s spending limit (Max cost per run).'); break; }
            offset += rows.length;
            if (!page.more) break;
            if (pushed >= maxRows) { notes.push(`Stopped at Max rows (${maxRows}); ${page.count_matching - offset} more match. ${BULK}`); break; }
        }
        if (!pushed) notes.push('No row matches these filters.');
    }

    const summary = [`Pushed ${pushed} row(s)${charged ? `; ${charged} billable` : ''}.`, ...notes].join(' ');
    log.info(summary);
    await Actor.exit(redact(summary));
} catch (err) {
    const msg = redact(err?.message || err);
    log.error(msg);
    await Actor.fail(msg);
}

function compactObj(o) {
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}
