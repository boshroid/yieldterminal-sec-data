// YieldTerminal Earnings Results (v2, 2026-11-29; stakes and insiders added 2026-11-30): SEC-filing earnings data into an Apify dataset, no API key needed.
// The Actor reads the data with the owner's secret (env var YT_ACTOR_SECRET, set as a secret in the Apify console) and charges
// per row through Apify's pay-per-event pricing (event "result-row"). Samples and the status check are free and need no secret,
// so the default input (the NVDA company sample) always runs.
// Spec of the underlying API: https://yieldterminalpro.com/openapi.json
import { Actor, log } from 'apify';
import { YieldTerminal, SAMPLE_TICKERS, VERSION } from 'yieldterminal';

const BASE = 'https://yieldterminalpro.com/api/apps/6a44fce3122251d9ebac82ed/functions';
const UA = `yieldterminal-apify/0.3 (yieldterminal-node/${VERSION})`;
const EVENT = 'result-row';
const BULK = 'Bulk history: https://yieldterminalpro.com/dataset (files) or https://yieldterminalpro.com/earnings-api (API).';

// Per-run limits. They keep one run small and keep the Actor from rebuilding the point-in-time dataset sold on /dataset.
const MAX_ROWS = 1000; // rows per run, whatever the input says
const DEFAULT_ROWS = 100;
const MAX_QUARTERS = 8; // history quarters per company (the API holds up to 20; the full history is in the dataset)
const MAX_TICKERS = 50; // tickers per run
const WINDOW_DAYS = 90; // results, outlook and events by filing day: the last 90 days only

const FREE = new Set(['sample-company', 'sample-results', 'sample-outlook', 'status']);
const PAID = new Set(['company', 'results', 'outlook', 'events', 'capital', 'risk', '13f', 'capex', 'scorecard', 'stakes', 'insiders']);
// Per-ticker context saved free to the key-value store (SUMMARY), never charged as rows.
const SUMMARY_FIELDS = {
    stakes: ['as_of', 'window', 'summary', 'latest_stake_by_filer', 'rows_total', 'truncated'],
    insiders: ['as_of', 'window', 'filings', 'summary', 'rows_total', 'rows_included', 'truncated', 'truncation_note'],
};

// Arrays in each response that become one dataset item per element: [response field, item kind].
const ROWS = {
    results: [['results', 'result']],
    company: [['results', 'release'], ['quarterly_history', 'history'], ['history_ext', 'history_ext']],
    outlook: [['outlook', 'outlook']],
    scorecard: [['rows', 'score']],
    '13f': [['holders', 'holder'], ['gone', 'holder_gone']],
    capital: [['quarters', 'capital']],
    risk: [['added', 'risk_added'], ['removed', 'risk_removed'], ['reworded', 'risk_reworded']],
    events: [['events', 'event']],
    stakes: [['schedule_13d_13g', 'stake_filing'], ['form_144', 'proposed_sale_notice'], ['late_filing_notices', 'late_filing_notice']],
    insiders: [['rows', 'form4_row']],
};
const HISTORY_FIELDS = new Set(['quarterly_history', 'history_ext', 'quarters']);
const DATE_KEYS = ['period_end', 'quarter_end', 'period'];
const PARENT_FIELDS = ['ticker', 'company', 'cik'];
const SKIPPABLE = new Set([400, 403, 404]);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const day = (v) => (v ? String(v).trim().slice(0, 10) : undefined);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

let secret = '';
const redact = (text) => {
    const s = String(text ?? '');
    return secret ? s.split(secret).join('[secret]') : s;
};

class ApiError extends Error {
    constructor(status, body) {
        super((body && (body.error || body.message)) || `HTTP ${status}`);
        this.status = status;
        this.code = body?.code;
    }
}

function describe(err) {
    const msg = redact(err?.message || err);
    const code = err?.code ? `, code ${err.code}` : '';
    switch (err?.status) {
        case 401: return `The Actor's data connection is not set up yet (401${code}). Samples still run; please try again later or email yieldterminalpro@gmail.com.`;
        case 403: return `Not available through this Actor (403${code}): ${msg}`;
        case 404: return `No data for that request (404${code}): ${msg}`;
        case 429: return `The data source is busy (429): ${msg}`;
        default: return msg;
    }
}

// Newest N quarters of a history array (the API sends some oldest first, some newest first).
function newest(rows, n) {
    if (!Array.isArray(rows) || rows.length <= n) return rows;
    const key = DATE_KEYS.find((k) => rows.some((r) => isObj(r) && r[k]));
    if (!key) return rows.slice(0, n);
    return [...rows].sort((a, b) => String(b?.[key] ?? '').localeCompare(String(a?.[key] ?? ''))).slice(0, n);
}

function makeRow(kind, row, parent, sample) {
    const item = { kind };
    const src = isObj(row) ? row : { value: row };
    for (const f of PARENT_FIELDS) {
        const v = src[f] ?? parent[f];
        if (v !== undefined && v !== null) item[f] = v;
    }
    // Spread as-is: a withheld figure stays absent (never filled with 0).
    Object.assign(item, src);
    if (sample) item.sample = true;
    return item;
}

function toRows(endpoint, body, sample, quarters) {
    if (!isObj(body)) return [];
    if (endpoint === 'capex' && Array.isArray(body.companies)) {
        return body.companies.flatMap(({ quarters: qs, ...co }) => (newest(qs || [], quarters) || [])
            .map((q) => makeRow('capex', { unit: body.unit, ...co, ...q }, body, sample)));
    }
    const found = (ROWS[endpoint] || []).filter(([field]) => Array.isArray(body[field]));
    if (found.length) {
        return found.flatMap(([field, kind]) => {
            const list = HISTORY_FIELDS.has(field) ? newest(body[field], quarters) : body[field];
            return list.map((r) => makeRow(kind, r, body, sample));
        });
    }
    // Multi-ticker answer keyed by ticker ({ AAPL: {...}, MSFT: {...} }): one body per ticker.
    if (!body.ticker) {
        for (const v of Object.values(body)) {
            const entries = isObj(v) ? Object.entries(v) : [];
            if (entries.length && entries.every(([t, x]) => /^[A-Z][A-Z0-9.-]{0,9}$/.test(t) && isObj(x))) {
                return entries.flatMap(([t, x]) => toRows(endpoint, { ticker: t, ...x }, sample, quarters));
            }
        }
    }
    const field = Object.keys(body).find((k) => Array.isArray(body[k]) && body[k].some(isObj));
    if (field) return body[field].map((r) => makeRow(endpoint, r, body, sample));
    const { note, ...rest } = body;
    return [makeRow(endpoint, rest, {}, sample)];
}

async function paidCall(params) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    let res;
    try {
        res = await fetch(`${BASE}/data-api?${qs}`, {
            headers: { Accept: 'application/json', 'User-Agent': UA, 'x-ytp-actor-secret': secret },
            signal: AbortSignal.timeout(60_000),
        });
    } catch (err) {
        throw new Error(`Could not reach yieldterminalpro.com: ${redact(err?.message || err)}`);
    }
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) throw new ApiError(res.status, body);
    if (!isObj(body)) throw new Error('The API returned a body that is not JSON.');
    return body;
}

await Actor.init();
let pushed = 0;
let charged = 0;
let calls = 0;

try {
    const input = (await Actor.getInput()) || {};
    let endpoint = String(input.endpoint || 'sample-company');
    secret = String(process.env.YT_ACTOR_SECRET || '').trim();
    const tickers = [...new Set((input.tickers || []).map((t) => String(t).trim().toUpperCase()).filter(Boolean))];
    const maxRows = Math.min(MAX_ROWS, Math.max(1, parseInt(input.maxRows, 10) || DEFAULT_ROWS));
    const quarters = Math.min(MAX_QUARTERS, Math.max(1, parseInt(input.historyQuarters, 10) || MAX_QUARTERS));
    const item = input.item || undefined;
    const notes = [];

    if (!FREE.has(endpoint) && !PAID.has(endpoint)) throw new Error(`Unknown data set "${endpoint}".`);
    if (tickers.length > MAX_TICKERS) throw new Error(`At most ${MAX_TICKERS} tickers per run (got ${tickers.length}). ${BULK}`);

    // Owner setup not finished (no secret): fall back to the free sample that covers the request, if there is one.
    if (PAID.has(endpoint) && !secret) {
        const fallback = endpoint === 'company' && (!tickers.length || SAMPLE_TICKERS.includes(tickers[0])) ? 'sample-company'
            : endpoint === 'results' ? 'sample-results' : endpoint === 'outlook' ? 'sample-outlook' : null;
        if (!fallback) {
            throw new Error(`The ${endpoint} data set is not switched on yet; the free samples run now (NVDA, WMT, TJX, HD, TGT). Nothing was charged.`);
        }
        const msg = `The paid data connection is not set up yet, so this run returns the free ${fallback.slice(7)} sample instead. Nothing is charged.`;
        log.warning(msg);
        notes.push(msg);
        endpoint = fallback;
    }

    // The last 90 days only, for anything chosen by filing day.
    const cutoff = new Date(Date.now() - WINDOW_DAYS * 86400_000).toISOString().slice(0, 10);
    const inWindow = (label, d) => {
        if (!d) return;
        if (!DAY_RE.test(d)) throw new Error(`${label} must be YYYY-MM-DD.`);
        if (d < cutoff) throw new Error(`${label} ${d} is more than ${WINDOW_DAYS} days ago (this Actor covers filing days from ${cutoff} on). ${BULK}`);
    };
    const date = day(input.date);
    const [from, to] = [day(input.dateFrom), day(input.dateTo)];
    inWindow('Filing day', date);
    inWindow('From', from);
    inWindow('To', to);

    const sample = endpoint.startsWith('sample-');
    const shape = sample ? endpoint.slice(7) : endpoint;
    const yt = new YieldTerminal({ apiKey: '', timeoutMs: 60_000, userAgent: UA });
    let attributionSaved = false;
    let full = false;
    const summaries = {};

    log.info(`Data set: ${endpoint}${tickers.length ? `, tickers: ${tickers.join(', ')}` : ''}; up to ${maxRows} rows, ${quarters} history quarters.`);

    const pushRows = async (label, fn) => {
        if (full) return null;
        calls += 1;
        const body = await fn();
        if (!attributionSaved && isObj(body) && typeof body.note === 'string') {
            await Actor.setValue('ATTRIBUTION', {
                attribution: 'Data: YieldTerminal Pro (yieldterminalpro.com)',
                note: body.note,
                ...(body.sample_note ? { sample_note: body.sample_note } : {}),
            });
            attributionSaved = true;
        }
        if (SUMMARY_FIELDS[shape] && isObj(body) && body.ticker) {
            summaries[body.ticker] = Object.fromEntries(SUMMARY_FIELDS[shape].filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));
        }
        let rows = toRows(shape, body, sample, quarters);
        if (pushed + rows.length > maxRows) {
            rows = rows.slice(0, maxRows - pushed);
            full = true;
            notes.push(`Stopped at Max rows (${maxRows}).`);
        }
        if (!rows.length) { log.info(`${label}: 0 rows`); return body; }
        if (sample || shape === 'status') {
            await Actor.pushData(rows); // free
            pushed += rows.length;
        } else {
            // One "result-row" event per row. Apify trims the push to the run's spending limit and reports it.
            // Count only "result-row": r.chargedCount also adds the SDK's local, unpriced apify-default-dataset-item tally.
            const cm = Actor.getChargingManager();
            const before = cm.getChargedEventCount(EVENT);
            const r = await Actor.pushData(rows, EVENT);
            const n = cm.getChargedEventCount(EVENT) - before;
            pushed += r && r.eventChargeLimitReached ? n : rows.length;
            charged += n;
            if (r && r.eventChargeLimitReached) {
                full = true;
                notes.push('Stopped at the run\'s spending limit (Max cost per run).');
            }
        }
        log.info(`${label}: ${rows.length} row(s)`);
        return body;
    };

    // One call per group of tickers; a 400/403/404 skips that group, anything else stops the run.
    const eachGroup = async (size, fn) => {
        if (!tickers.length) throw new Error(`The ${endpoint} data set needs at least one ticker.`);
        const groups = [];
        for (let i = 0; i < tickers.length; i += size) groups.push(tickers.slice(i, i + size));
        const failed = [];
        for (const g of groups) {
            if (full) break;
            try {
                await pushRows(g.join(','), () => fn(g));
            } catch (err) {
                if (!SKIPPABLE.has(err?.status)) throw err;
                failed.push(`${g.join(',')}: ${describe(err)}`);
                log.warning(`Skipped ${failed.at(-1)}`);
            }
        }
        if (failed.length === groups.length) throw new Error(failed.join(' | '));
        if (failed.length) notes.push(`Skipped ${failed.length} of ${groups.length} call(s); see the log.`);
    };
    const tickerOrTickers = (g) => (g.length === 1 ? { ticker: g[0] } : { tickers: g.join(',') });

    switch (endpoint) {
        case 'sample-company': {
            const t = tickers[0] || 'NVDA';
            if (!SAMPLE_TICKERS.includes(t)) {
                throw new Error(`The free company sample covers ${SAMPLE_TICKERS.join(', ')}. For ${t}, pick the Company data set.`);
            }
            await pushRows(`Sample ${t}`, () => yt.sample(t));
            break;
        }
        case 'sample-results':
        case 'sample-outlook':
            await pushRows('Sample', () => yt.sample({ endpoint: shape }));
            break;
        case 'status':
            await pushRows('Status', () => yt.status());
            break;
        case 'company':
        case '13f':
        case 'stakes':
        case 'insiders':
            await eachGroup(1, (g) => paidCall({ endpoint, ticker: g[0] }));
            break;
        case 'results':
            await pushRows('Results', () => paidCall({ endpoint, date }));
            break;
        case 'outlook':
            if (tickers.length) {
                await eachGroup(1, async (g) => {
                    const body = await paidCall({ endpoint, ticker: g[0] });
                    if (Array.isArray(body.outlook)) body.outlook = body.outlook.filter((r) => String(r.filed || '') >= cutoff);
                    return body;
                });
            } else {
                await pushRows('Outlook', () => paidCall({ endpoint, date }));
            }
            break;
        case 'capex':
            if (tickers.length) await eachGroup(1, (g) => paidCall({ endpoint, ticker: g[0] }));
            else await pushRows('Capex board', () => paidCall({ endpoint }));
            break;
        case 'scorecard':
            await pushRows('Scorecard', () => paidCall({ endpoint, season: input.season || undefined }));
            break;
        case 'capital':
        case 'risk':
            await eachGroup(25, (g) => paidCall({ endpoint, ...tickerOrTickers(g) }));
            break;
        case 'events': {
            const recent = async (p) => {
                const body = await paidCall({ endpoint, item, ...p });
                if (Array.isArray(body.events)) body.events = body.events.filter((r) => String(r.filed || r.date || '') >= cutoff);
                return body;
            };
            if (tickers.length) await eachGroup(25, (g) => recent(tickerOrTickers(g)));
            else if (from && to) await pushRows(`Events ${from} to ${to}`, () => recent({ from, to }));
            else if (from || to) throw new Error('Events by range needs both From and To.');
            else await pushRows('Events', () => recent({ date }));
            break;
        }
        default:
            throw new Error(`Unknown data set "${endpoint}".`);
    }

    if (Object.keys(summaries).length) await Actor.setValue('SUMMARY', summaries); // free
    const summary = [`Pushed ${pushed} row(s) from ${calls} call(s)${charged ? `; ${charged} billable row(s)` : ''}.`, ...notes].join(' ');
    log.info(summary);
    await Actor.exit(redact(summary));
} catch (err) {
    const msg = describe(err);
    log.error(msg);
    await Actor.fail(redact(msg));
}
