/**
 * Walkthrough of the survey status, from the wizard to the screens that read
 * it. Written for two faults found while testing the layout work of Dec 2026:
 *
 *   - the wizard never told the server how far a survey got, so a survey
 *     filled up to the signature still read "Bozza" everywhere;
 *   - Documenti offered "Genera Tutti" for a client whose survey was not
 *     handed in, which the server refuses.
 *
 * Like the other walkthroughs it is a probe, not a pass/fail suite: each
 * observation prints as PASS / FAIL / INFO and lands in <out>/report.json.
 * The process exits non-zero only when the walkthrough itself breaks.
 *
 * It creates two clients in the tenant it runs as ("Probe Bozza SRL" and
 * "Probe Consegnato SRL") and deletes them at the end.
 *
 * Usage (from frontend/, with the API and the app running):
 *
 *   node tests/e2e/survey-status-walkthrough.mjs --seed
 *       registers a throwaway tenant on E2E_API_URL through the sign-up form
 *       and walks as that tenant. Refused against a non-local API unless
 *       E2E_ALLOW_REMOTE_SEED=1.
 *
 *   E2E_EMAIL=… E2E_PASSWORD=… node tests/e2e/survey-status-walkthrough.mjs
 *       walks as an existing user.
 *
 * Optional: E2E_BASE_URL (http://localhost:3000), E2E_API_URL
 * (http://localhost:8000), E2E_OUT_DIR (tests/e2e/out/survey-status),
 * E2E_CHROMIUM_PATH.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const API = process.env.E2E_API_URL || 'http://localhost:8000';
const OUT = path.resolve(process.env.E2E_OUT_DIR || 'tests/e2e/out/survey-status');
const SEED = process.argv.includes('--seed');
fs.mkdirSync(OUT, { recursive: true });

const report = { checks: [] };
const summary = { pass: 0, fail: 0 };
function check(id, ok, detail) { report.checks.push({ id, ok, detail }); summary[ok ? 'pass' : 'fail'] += 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} :: ${detail}`); }
function info(id, detail) { report.checks.push({ id, ok: null, detail }); console.log(`INFO ${id} :: ${detail}`); }

async function api(pathname, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}/api/v1${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${pathname} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const browser = await chromium.launch(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {});

// ---------------------------------------------------------------------------
// Tenant: seeded through the real sign-up form, or provided.
// ---------------------------------------------------------------------------
let EMAIL = process.env.E2E_EMAIL;
let PASS = process.env.E2E_PASSWORD;
if (SEED) {
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API);
  if (!local && process.env.E2E_ALLOW_REMOTE_SEED !== '1') {
    console.error(`--seed refused: E2E_API_URL=${API} is not local. Set E2E_ALLOW_REMOTE_SEED=1 to seed a throwaway tenant there anyway.`);
    process.exit(2);
  }
  const stamp = Date.now().toString(36);
  EMAIL = `e2e-survey-${stamp}@n2o-e2e.it`;
  PASS = `E2e-Survey-${stamp}!`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'it-IT' });
  const pg = await ctx.newPage();
  await pg.goto(`${BASE}/register`, { waitUntil: 'networkidle' });
  await pg.fill('input[name=full_name]', 'Tester Sopralluogo');
  await pg.fill('input[name=email]', EMAIL);
  await pg.fill('input[name=password]', PASS);
  await pg.fill('input[name=confirm_password]', PASS);
  await pg.fill('input[name=organization_name]', 'Studio E2E Sopralluogo');
  await Promise.all([pg.waitForURL((u) => !u.pathname.startsWith('/register'), { timeout: 120000 }), pg.click('button[type=submit]')]);
  check('seed.signup', !new URL(pg.url()).pathname.startsWith('/login'), `sign-up form lands on ${new URL(pg.url()).pathname}`);
  await ctx.close();
}
if (!EMAIL || !PASS) { console.error('Set E2E_EMAIL and E2E_PASSWORD, or pass --seed.'); process.exit(2); }
const { access_token: token } = await api('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASS } });

// ---------------------------------------------------------------------------
// Two clients: one never opened in the wizard, one handed in.
// ---------------------------------------------------------------------------
const company = (ragione_sociale) => ({
  ragione_sociale,
  partita_iva: '12345678903',
  codice_ateco: '16.23',
  sede_legale_via: 'Via Roma 1',
  sede_legale_citta: 'Pozzuolo Martesana',
  cap_legale: '20060',
  provincia_legale: 'MI',
  attivita: 'Lavorazione legno',
  email: 'info@example.com',
});
const created = [];
async function client(name, { people }) {
  const { id } = await api('/aziende', { method: 'POST', token, body: company(name) });
  created.push(id);
  await api(`/aziende/${id}/ambienti`, { method: 'POST', token, body: { nome: 'Reparto', tipo: 'produzione', superficie_mq: 200 } });
  if (people) {
    await api(`/aziende/${id}/persone`, { method: 'POST', token, body: { nominativo: 'Mario Rossi', mansione: 'Titolare', ruolo_rspp: true, ruolo_datore_lavoro: true } });
  }
  return id;
}
const statusOf = async (id) => (await api(`/aziende/${id}`, { token })).survey_status;

let broke = false;
try {
  const draftId = await client('Probe Bozza SRL', { people: false });
  const doneId = await client('Probe Consegnato SRL', { people: true });
  await api(`/aziende/${doneId}/survey/complete`, { method: 'POST', token });
  check('seed.statuses', (await statusOf(draftId)) === 'draft' && (await statusOf(doneId)) === 'completed',
    `new client "${await statusOf(draftId)}", handed-in client "${await statusOf(doneId)}"`);

  // -------------------------------------------------------------------------
  // Sign in through the form.
  // -------------------------------------------------------------------------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'it-IT' });
  const page = await ctx.newPage();
  // Console errors, and requests that failed. A missing logo or presentation
  // photo answers 404 by design and is left out of both.
  const consoleErrors = [];
  const failedRequests = [];
  const OPTIONAL = /\/branding\/logo$|\/foto-presentazione$/;
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 160)}`); });
  page.on('response', (r) => { if (r.status() >= 400 && !OPTIONAL.test(new URL(r.url()).pathname)) failedRequests.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  // networkidle: the form must be hydrated before it is submitted.
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[name=email]', EMAIL);
  await page.fill('input[name=password]', PASS);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 120000 }), page.click('button[type=submit]')]);

  // Leaving a screen in the middle of a request aborts it, and the app logs
  // that as an error of its own: let the screen settle before the next one.
  // Counted here because `waitForLoadState('networkidle')` answers at once
  // after a client-side transition, such as the one that follows the sign-in.
  let inFlight = 0;
  let lastActivity = Date.now();
  const settled = () => { inFlight = Math.max(0, inFlight - 1); lastActivity = Date.now(); };
  page.on('request', () => { inFlight += 1; lastActivity = Date.now(); });
  page.on('requestfinished', settled);
  page.on('requestfailed', settled);
  const settle = async () => {
    const start = Date.now();
    while (Date.now() - start < 15000) {
      if (inFlight === 0 && Date.now() - lastActivity > 500) return;
      await page.waitForTimeout(100);
    }
  };
  const go = async (pathname) => {
    await settle();
    await page.goto(`${BASE}${pathname}`, { waitUntil: 'networkidle' });
  };

  // -------------------------------------------------------------------------
  // 1. The wizard reports each step left with "Avanti".
  // -------------------------------------------------------------------------
  const stepSaved = () => page.waitForResponse(
    (r) => /\/survey\/step\/\d+$/.test(new URL(r.url()).pathname) && r.request().method() === 'PUT',
    { timeout: 8000 },
  ).then((r) => `${new URL(r.url()).pathname.split('/').pop()}:${r.status()}`).catch(() => 'none');
  const avanti = page.getByRole('button', { name: /^Avanti/ });
  const indietro = page.getByRole('button', { name: /^Indietro/ });

  await go(`/survey/${draftId}`);
  await avanti.waitFor({ timeout: 30000 });
  check('wizard.opening.keeps.draft', (await statusOf(draftId)) === 'draft', `opening the wizard leaves the status "${await statusOf(draftId)}"`);

  let saved = stepSaved();
  await avanti.click();
  let call = await saved;
  check('wizard.avanti.reports.step1', call === '1:200', `Avanti on "Dati azienda" → PUT survey/step/${call}`);
  check('wizard.status.step1', (await statusOf(draftId)) === 'step_1', `status after the first Avanti: "${await statusOf(draftId)}"`);

  saved = stepSaved();
  await avanti.click();
  call = await saved;
  check('wizard.avanti.reports.step2', call === '2:200', `Avanti on "Ambienti" → PUT survey/step/${call}`);

  saved = stepSaved();
  await avanti.click();
  call = await saved;
  check('wizard.status.step3', call === '3:200' && (await statusOf(draftId)) === 'step_3', `after three steps: PUT ${call}, status "${await statusOf(draftId)}"`);

  // Back to "Ambienti" and forward again: the furthest step stays.
  await indietro.click();
  await indietro.click();
  saved = stepSaved();
  await avanti.click();
  call = await saved;
  check('wizard.back.keeps.furthest', call === '2:200' && (await statusOf(draftId)) === 'step_3', `Avanti from an earlier step: PUT ${call}, status stays "${await statusOf(draftId)}"`);
  await page.screenshot({ path: path.join(OUT, '01-wizard.png') });

  // -------------------------------------------------------------------------
  // 2. The screens that read the status.
  // -------------------------------------------------------------------------
  await go('/aziende');
  const row = page.locator('tr, li, article').filter({ hasText: 'Probe Bozza SRL' }).first();
  await row.waitFor({ timeout: 30000 });
  const rowText = (await row.innerText()).replace(/\s+/g, ' ');
  check('clients.badge.in-corso', /In corso/.test(rowText) && !/Bozza(?! SRL)/.test(rowText), `clients list row: "${rowText.slice(0, 140)}"`);

  const kpis = await api('/aziende/dashboard/kpis', { token });
  check('kpis.in-corso', kpis.sopralluoghi_in_corso >= 1, `dashboard figures from the API: ${kpis.sopralluoghi_in_corso} in corso, ${kpis.bozze} bozze`);

  // -------------------------------------------------------------------------
  // 3. Documenti: "Genera Tutti" only where the server accepts it.
  // -------------------------------------------------------------------------
  const batch = page.getByRole('button', { name: 'Genera Tutti' });
  await go(`/documents?azienda=${draftId}`);
  await page.getByText('Probe Bozza SRL').first().waitFor({ timeout: 30000 });
  const refused = await fetch(`${API}/api/v1/aziende/${draftId}/documents/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ tipi_documento: ['allegato_vdt'] }),
  });
  check('documents.server.refuses.batch', refused.status === 409, `POST documents/batch for a survey not handed in → ${refused.status}`);
  const offered = (await batch.count()) > 0 && (await batch.first().isEnabled());
  check('documents.batch.not-offered', !offered, offered ? '"Genera Tutti" is offered and enabled for a survey not handed in' : '"Genera Tutti" is not offered as a working button');
  const toSurvey = page.getByRole('link', { name: /sopralluogo/i }).and(page.locator(`a[href="/survey/${draftId}"]`));
  check('documents.survey.link', (await toSurvey.count()) > 0, `link to the client's survey on the page: ${await toSurvey.count()}`);
  const hint = 'Si attiva quando il sopralluogo è completato e firmato';
  check('documents.hint.visible', await page.getByText(hint).first().isVisible().catch(() => false), `the reason is on the page in words: "${hint}"`);
  await page.screenshot({ path: path.join(OUT, '02-documents-draft.png') });

  await go(`/documents?azienda=${doneId}`);
  await page.getByText('Probe Consegnato SRL').first().waitFor({ timeout: 30000 });
  check('documents.batch.offered.when-handed-in', (await batch.count()) > 0 && (await batch.first().isEnabled()), '"Genera Tutti" is offered for a survey handed in');
  check('documents.no-hint.when-handed-in', !(await page.getByText(hint).first().isVisible().catch(() => false)), 'no reason shown when nothing is blocked');
  await page.screenshot({ path: path.join(OUT, '03-documents-handed-in.png') });

  check('console.errors', consoleErrors.length === 0, consoleErrors.length ? consoleErrors.slice(0, 3).join(' | ') : 'no console error');
  check('failed.requests', failedRequests.length === 0, failedRequests.length ? failedRequests.slice(0, 5).join(' | ') : 'no failed request');
  await ctx.close();
} catch (err) {
  broke = true;
  console.error('WALKTHROUGH BROKE:', err);
} finally {
  for (const id of created) {
    await api(`/aziende/${id}`, { method: 'DELETE', token }).catch((err) => info('cleanup', `could not delete ${id}: ${err.message}`));
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ summary, ...report }, null, 2));
  console.log(`\n${summary.pass} pass, ${summary.fail} fail → ${path.join(OUT, 'report.json')}`);
}
process.exit(broke ? 1 : 0);
