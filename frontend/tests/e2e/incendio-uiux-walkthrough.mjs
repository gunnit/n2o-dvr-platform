/**
 * Browser walkthrough of the Valutazione Rischio Incendio page
 * (/assessments/incendio/[aziendaId]) — the script behind
 * UI-UX-AUDIT-INCENDIO-2026-09-07.md. Since December 2026 the page is a
 * folding list: one results panel, each area a row with its name, level chip
 * and completeness mark, one area open at a time. Every area stays mounted
 * while folded, so its fields are in the DOM but hidden: open an area
 * (`openArea`) before clicking or filling inside it.
 *
 * It is an audit probe, not a pass/fail suite: every observation is printed
 * as PASS / FAIL / INFO and written to <out>/report.json together with the
 * screenshots. The process exits non-zero only when the walkthrough itself
 * breaks (selector drift, server down), never because a check failed.
 *
 * Usage (from frontend/, with the API and `next dev` running):
 *
 *   node tests/e2e/incendio-uiux-walkthrough.mjs --seed
 *       registers a throwaway tenant on E2E_API_URL, creates one azienda with
 *       three ambienti, then runs the walkthrough as that tenant. Refused
 *       against a non-local API unless E2E_ALLOW_REMOTE_SEED=1.
 *
 *   E2E_EMAIL=… E2E_PASSWORD=… E2E_AZIENDA_ID=… node tests/e2e/incendio-uiux-walkthrough.mjs
 *       runs against an existing tenant. The azienda needs at least three
 *       ambienti; the "initial state" checks assume no saved valutazione yet
 *       (the script saves, re-saves and reloads, so use a throwaway azienda).
 *
 * Optional: E2E_BASE_URL (http://localhost:3000), E2E_API_URL
 * (http://localhost:8000), E2E_OUT_DIR (tests/e2e/out/incendio),
 * E2E_CHROMIUM_PATH (executable to launch instead of Playwright's download),
 * E2E_AXE_PATH (a local axe.min.js — the axe scan is skipped without it).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const API = process.env.E2E_API_URL || 'http://localhost:8000';
const OUT = path.resolve(process.env.E2E_OUT_DIR || 'tests/e2e/out/incendio');
const SEED = process.argv.includes('--seed');
fs.mkdirSync(OUT, { recursive: true });

const TITLES = { inf: 'Infiammabilità delle sostanze', si: 'Sorgenti di innesco', pi: "Propagazione dell'incendio" };
const report = { checks: [], console: [], network: [], dialogs: [], http4xx: [], axe: null };
const summary = { pass: 0, fail: 0 };
function check(id, ok, detail) { report.checks.push({ id, ok, detail }); summary[ok ? 'pass' : 'fail'] += 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} :: ${detail}`); }
function info(id, detail) { report.checks.push({ id, ok: null, detail }); console.log(`INFO ${id} :: ${detail}`); }
async function shot(pg, name, full = true) { await pg.screenshot({ path: path.join(OUT, name + '.png'), fullPage: full }); }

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

// ---------------------------------------------------------------------------
// Tenant: seeded or provided.
// ---------------------------------------------------------------------------
let EMAIL = process.env.E2E_EMAIL;
let PASS = process.env.E2E_PASSWORD;
let AZID = process.env.E2E_AZIENDA_ID;
let token;
if (SEED) {
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API);
  if (!local && process.env.E2E_ALLOW_REMOTE_SEED !== '1') {
    console.error(`--seed refused: E2E_API_URL=${API} is not local. Set E2E_ALLOW_REMOTE_SEED=1 to seed a throwaway tenant there anyway.`);
    process.exit(2);
  }
  const stamp = Date.now().toString(36);
  EMAIL = `e2e-incendio-${stamp}@n2o-e2e.it`;
  PASS = `E2e-Incendio-${stamp}!`;
  ({ access_token: token } = await api('/auth/register', { method: 'POST', body: { email: EMAIL, password: PASS, full_name: 'Tester Antincendio', organization_name: 'Studio E2E Incendio' } }));
  ({ id: AZID } = await api('/aziende', { method: 'POST', token, body: { ragione_sociale: 'Falegnameria Rossi SRL', sede_legale_via: 'Via Roma 1', sede_legale_citta: 'Milano', cap_legale: '20100', provincia_legale: 'MI', attivita: 'Lavorazione legno e verniciatura' } }));
  for (const amb of [
    { nome: 'Magazzino vernici', tipo: 'magazzino', superficie_mq: 120 },
    { nome: 'Reparto verniciatura', tipo: 'produzione', superficie_mq: 300 },
    { nome: 'Uffici amministrativi', tipo: 'ufficio', superficie_mq: 80 },
  ]) await api(`/aziende/${AZID}/ambienti`, { method: 'POST', token, body: amb });
  info('seed', `tenant ${EMAIL} / azienda ${AZID} created on ${API}`);
} else {
  if (!EMAIL || !PASS || !AZID) { console.error('Set E2E_EMAIL, E2E_PASSWORD and E2E_AZIENDA_ID, or pass --seed.'); process.exit(2); }
  ({ access_token: token } = await api('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASS } }));
}
const ambienti = (await api(`/aziende/${AZID}/ambienti`, { token })).sort((a, b) => a.ordine - b.ordine);
if (ambienti.length < 3) { console.error(`Azienda ${AZID} has ${ambienti.length} ambienti; the walkthrough needs three.`); process.exit(2); }
const [A0, A1, A2] = ambienti;
const PAGE_URL = `${BASE}/assessments/incendio/${AZID}`;

// ---------------------------------------------------------------------------
// Browser plumbing.
// ---------------------------------------------------------------------------
function wire(pg, tag) {
  pg.on('console', (m) => { if (['error', 'warning'].includes(m.type())) report.console.push({ tag, type: m.type(), text: m.text().slice(0, /hydrat/i.test(m.text()) ? 2500 : 400) }); });
  pg.on('pageerror', (e) => report.console.push({ tag, type: 'pageerror', text: String(e).slice(0, 400) }));
  pg.on('dialog', async (d) => { report.dialogs.push({ tag, type: d.type(), message: d.message() }); await d.accept(); });
  pg.on('response', (r) => {
    const u = r.url();
    if (r.status() >= 400) report.http4xx.push({ tag, status: r.status(), url: u.slice(0, 160) });
    if (u.startsWith(API) || u.includes('/api/auth/session')) report.network.push({ tag, method: r.request().method(), url: u.replace(API, '').replace(BASE, ''), status: r.status() });
  });
}
async function openPage(pg) {
  await pg.goto(PAGE_URL, { waitUntil: 'domcontentloaded' });
  await pg.waitForSelector('h1:has-text("Valutazione Rischio Incendio")', { timeout: 120000 });
  await pg.waitForFunction(() => !document.body.innerText.includes('Caricamento…'), null, { timeout: 120000 });
  await pg.waitForTimeout(600);
}
async function waitMeasures(pg) { await pg.waitForFunction(() => !document.body.innerText.includes('Caricamento misure'), null, { timeout: 60000 }).catch(() => {}); await pg.waitForTimeout(200); }
// What stays on screen while scrolled. The VV.F. banner and the results panel
// are in flow; only the open area's row is pinned, from `lg`, under the app
// header. `pinnedPct` is the share of the viewport taken by pinned blocks of
// this page (the app header is not counted), `overlap` whether banner and
// open row cover each other.
const stickyEval = () => {
  const alert = [...document.querySelectorAll('[role="alert"]')].find((e) => e.textContent.includes('VV.F.'));
  const openRow = document.querySelector('[id^="incendio-area-"][id$="-header"][aria-expanded="true"]')?.parentElement ?? null;
  const results = document.querySelector('section[aria-labelledby="incendio-esito"]');
  const appHeader = document.querySelector('header');
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const visible = Math.max(0, Math.min(b.bottom, innerHeight) - Math.max(b.top, 0)); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height), visible: Math.round(visible), sticky: getComputedStyle(el).position === 'sticky' }; };
  const a = r(alert), o = r(openRow), res = r(results);
  const overlap = Boolean(a && o && a.visible > 0 && o.visible > 0 && o.top < a.bottom && a.top < o.bottom);
  const pinned = [a, o, res].filter((x) => x && x.sticky).reduce((sum, x) => sum + x.visible, 0);
  return { alert: a, openRow: o, results: res, appHeaderBottom: appHeader ? Math.round(appHeader.getBoundingClientRect().bottom) : null, vh: innerHeight, overlap, pinnedPct: Math.round((pinned / innerHeight) * 100) };
};
// The line beside "Salva valutazione" (saveHint in incendio-areas.ts).
const HELP = "text=/L'area è compilata|Tutte le \\d+ aree sono compilate|Prima di salvare:|Aggiungi almeno un'area/";

const browser = await chromium.launch(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'it-IT' });
const page = await ctx.newPage();
wire(page, 'desktop');
// One area = a row (`header`) and the form under it (`area`), on any page.
const headerOf = (pg, i) => pg.locator(`#incendio-area-${i}-header`);
const areaOf = (pg, i) => pg.locator(`#incendio-area-${i}-panel`);
async function openAreaOn(pg, i) { if ((await headerOf(pg, i).getAttribute('aria-expanded')) !== 'true') { await headerOf(pg, i).click(); await pg.waitForTimeout(250); } }
const rowText = async (pg, i) => (await headerOf(pg, i).innerText()).replace(/\s+/g, ' ').trim();
const header = (i) => headerOf(page, i);
const area = (i) => areaOf(page, i);
const openArea = (i) => openAreaOn(page, i);
const expanded = () => page.locator('[id^="incendio-area-"][id$="-header"]').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-expanded') === 'true'));
async function setScore(i, key, value) { await openArea(i); await area(i).getByRole('radiogroup', { name: TITLES[key] }).getByRole('radio').nth(value - 1).click(); await page.waitForTimeout(120); }
const areaCount = () => page.locator('input[id^="areas."][id$=".nome"]').count();
const resultsPanel = page.locator('section[aria-labelledby="incendio-esito"]');
const focusId = () => page.evaluate(() => document.activeElement.tagName.toLowerCase() + (document.activeElement.id ? '#' + document.activeElement.id : ''));
const saveBtn = page.getByRole('button', { name: /Salva valutazione|Salvataggio in corso/ });
const dirtyBadge = page.locator('span', { hasText: /^Modifiche non salvate$/ });
const banner = page.getByRole('alert').filter({ hasText: 'VV.F.' }).first();
let failed = false;

try {
  // ---- 1. login
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#email', { timeout: 120000 });
  await shot(page, '01-login', false);
  // Wait until React has taken the form over: a click before that is a plain
  // browser submit and the page comes back empty.
  await page.waitForFunction(() => { const f = document.querySelector('form'); return Boolean(f && Object.keys(f).some((k) => k.startsWith('__reactProps'))); }, null, { timeout: 120000 });
  await page.fill('#email', EMAIL); await page.fill('#password', PASS);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 120000 }), page.click('button[type=submit]')]);
  info('login.landing', 'after login → ' + page.url());
  await page.waitForTimeout(2500);
  await shot(page, '02-after-login', false);

  // ---- 2. discoverability
  // The hub picks the client from a table; a tenant with one client gets it
  // already selected.
  const ragione = (await api(`/aziende/${AZID}`, { token })).ragione_sociale;
  await page.goto(`${BASE}/assessments`, { waitUntil: 'domcontentloaded' });
  const link = page.locator(`a[href="/assessments/incendio/${AZID}"]`).first();
  const pick = page.getByRole('button', { name: ragione, exact: true }).first();
  await link.or(pick).first().waitFor({ timeout: 120000 });
  const preselected = await link.isVisible().catch(() => false);
  info('discover.hub.preselected', `client already selected on /assessments: ${preselected}`);
  if (!preselected) { await pick.click(); await page.waitForTimeout(500); }
  check('discover.hub.select', preselected || new URL(page.url()).searchParams.get('azienda') === AZID, 'azienda selectable on /assessments: ' + page.url().replace(BASE, ''));
  check('discover.hub.card', await link.isVisible().catch(() => false), 'Rischio Incendio card links to the page once an azienda is selected');
  await shot(page, '03-assessments-hub', true);
  await page.goto(`${BASE}/aziende/${AZID}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h1', { timeout: 120000 }); await page.waitForTimeout(2500);
  info('discover.azienda.page', `links to /assessments/incendio from /aziende/{id}: ${await page.locator('a[href*="/assessments/incendio"]').count()}; elements mentioning 'incendio': ${(await page.locator('text=/incendio/i').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').slice(0, 60)).join(' | ') || 'none'}`);
  await shot(page, '03b-azienda-detail', false);

  // ---- 3. initial state
  await openPage(page);
  await shot(page, '04-initial', true);
  const body0 = await page.innerText('body');
  check('initial.subtitle', body0.includes(ragione), 'subtitle shows ragione sociale');
  info('initial.breadcrumbs', (await page.locator('nav[aria-label="Breadcrumb"]').innerText().catch(() => '(no breadcrumb nav)')).replace(/\n+/g, ' › '));
  check('initial.single.area.open', JSON.stringify(await expanded()) === '[true]', 'a valutazione with one area opens on it: ' + JSON.stringify(await expanded()));
  const hdr0 = await rowText(page, 0);
  info('initial.area1.row', hdr0.slice(0, 160));
  // A new area has no scores: prefilled at 1-1-1 it read "Basso · 3/9" and
  // could be archived unassessed (audit of 7 Sep 2026, F6).
  check('initial.area1.prefilled.band', !/· \d\/9/.test(hdr0), 'a brand-new area carries no computed level until someone scores it: ' + hdr0.slice(0, 80));
  check('initial.area1.unscored', (await area(0).getByRole('radio', { checked: true }).count()) === 0, `none of the three scores is chosen on a new area (chosen: ${await area(0).getByRole('radio', { checked: true }).count()})`);
  check('initial.area1.no.complete.mark', (await header(0).getByRole('img', { name: 'Compilata' }).count()) === 0, 'a new area is not marked "Compilata"');
  check('initial.results.incomplete', /Incompleto/.test(await resultsPanel.innerText()) && !/Livello massimo/.test(await resultsPanel.innerText()), 'the results panel shows no level before any score');
  check('initial.area1.issue', /Manca il nome/.test(hdr0), 'the row says what is missing: ' + hdr0.slice(0, 80));
  info('initial.results', (await resultsPanel.innerText()).replace(/\n+/g, ' / ').slice(0, 260));
  check('initial.results.single', (await page.locator('text=Livello di rischio incendio').count()) === 1, 'one results panel on the page');
  check('initial.save.disabled', await saveBtn.isDisabled(), 'save disabled with empty area name');
  const help0 = await page.locator(HELP).first().innerText();
  info('initial.save.help', help0);
  check('initial.save.help.actionable', /Prima di salvare: Area 1 \(manca il nome\)/.test(help0), `helper names the area that blocks the save: "${help0}"`);
  check('initial.remove.disabled', await area(0).getByRole('button', { name: 'Rimuovi' }).isDisabled(), 'Rimuovi disabled when only one area');
  check('initial.not.archived', /Non ancora archiviata/.test(await resultsPanel.innerText()), 'results panel says nothing is in the file yet');

  // ---- 4. link ambiente
  const amb0 = page.locator('select[id="areas.0.ambiente_select"]');
  info('area1.ambiente.options', (await amb0.locator('option').allInnerTexts()).join(' | '));
  info('area1.ambiente.initial', 'initial value: ' + (await amb0.inputValue()));
  const editableBg = await page.locator('input[id="areas.0.nome"]').evaluate((e) => getComputedStyle(e).backgroundColor);
  await amb0.selectOption(A0.id);
  await page.waitForTimeout(400);
  const nome0 = page.locator('input[id="areas.0.nome"]');
  check('area1.name.autofill', (await nome0.inputValue()) === A0.nome, 'name auto-filled from ambiente: ' + (await nome0.inputValue()));
  const ro = await nome0.evaluate((e) => ({ readOnly: e.readOnly, bg: getComputedStyle(e).backgroundColor, cursor: getComputedStyle(e).cursor, title: e.title }));
  check('area1.name.readonly.cue', ro.readOnly && ro.bg !== editableBg, `readOnly=${ro.readOnly}, bg editable=${editableBg} vs readOnly=${ro.bg}, cursor=${ro.cursor}, title="${ro.title}"`);
  info('area1.scheda.visible', 'scheda ambiente block visible after linking: ' + (await page.locator('text=/Scheda ambiente/i').first().isVisible().catch(() => false)));
  info('page.save.buttons', 'buttons starting with Salva: ' + (await page.getByRole('button', { name: /^Salva/ }).allInnerTexts()).join(' | '));
  await shot(page, '05-linked-ambiente', true);

  // ---- 5. a named area is still not assessed: it needs its three scores
  const hdrNamed = await rowText(page, 0);
  const helpNamed = await page.locator(HELP).first().innerText();
  check('area1.named.unscored', /Punteggi incompleti/.test(hdrNamed) && !/Da correggere/.test(hdrNamed) && !/· \d\/9/.test(hdrNamed), 'a named area without scores asks for the scores: ' + hdrNamed.slice(0, 80));
  check('area1.unscored.save.blocked', (await saveBtn.isDisabled()) && /punteggi incompleti/.test(helpNamed), `save stays closed and says why: "${helpNamed}"`);
  check('area1.unscored.no.error', (await area(0).locator('text=Valore consentito').count()) === 0, 'no range error under a score nobody has touched');
  check('area1.unscored.no.measures', (await area(0).locator('text=/\\d+ \\/ \\d+ selezionate/').count()) === 0, 'no recommended measures before a level exists');
  await setScore(0, 'inf', 3); await setScore(0, 'si', 3);
  const hdrPartial = await rowText(page, 0);
  check('area1.partial.unscored', /Punteggi incompleti/.test(hdrPartial) && !/· \d\/9/.test(hdrPartial) && (await saveBtn.isDisabled()), 'two scores out of three are still incomplete: ' + hdrPartial.slice(0, 80));
  await shot(page, '05b-partial-scores', true);

  // ---- 5b. scores → Alto
  await setScore(0, 'pi', 3);
  await page.waitForTimeout(400);
  const hdrAlto = await rowText(page, 0);
  check('area1.band.alto', /Alto · 9\/9/.test(hdrAlto), 'row chip: ' + hdrAlto.slice(0, 80));
  check('area1.complete.mark', (await header(0).getByRole('img', { name: 'Compilata' }).count()) === 1, 'a complete area carries the "Compilata" mark');
  check('results.max.alto', /Livello massimo: Alto/.test(await resultsPanel.innerText()), 'results panel follows the scores');
  check('vvf.banner.visible', await banner.isVisible(), 'VVF banner appears on Alto');
  await page.waitForSelector('text=/Misure consigliate — livello Alto/', { timeout: 60000 });
  await waitMeasures(page);
  const toggles = area(0).locator('button[aria-pressed]');
  info('measures.loaded', `measure toggles for Alto: ${await toggles.count()}, counter: ${await area(0).locator('text=/\\d+ \\/ \\d+ selezionate/').innerText()}`);
  info('azione.alto', (await resultsPanel.innerText()).replace(/\n+/g, ' / ').slice(0, 300));
  check('azione.single', (await page.locator('text=Azione consigliata').count()) === 1, '"Azione consigliata" appears once');
  await shot(page, '06-alto', true);
  await page.evaluate(() => window.scrollTo(0, 900)); await page.waitForTimeout(400);
  const sd = await page.evaluate(stickyEval);
  check('sticky.desktop.no.overlap', !sd.overlap, 'banner vs open row while scrolled 900px: ' + JSON.stringify(sd));
  check('sticky.desktop.row', Boolean(sd.openRow?.sticky && sd.openRow.top === sd.appHeaderBottom), `open area row pinned right under the app header: row top ${sd.openRow?.top}, header bottom ${sd.appHeaderBottom}`);
  check('sticky.desktop.budget', sd.pinnedPct <= 10, `pinned blocks take ${sd.pinnedPct}% of the viewport`);
  await shot(page, '07-desktop-scrolled', false);
  await page.evaluate(() => window.scrollTo(0, 0));

  // ---- 6. measures interaction
  const first = toggles.first();
  const firstLabel = await first.locator('xpath=..').innerText();
  await first.click(); await page.waitForTimeout(200);
  check('measures.toggle.off', (await first.getAttribute('aria-pressed')) === 'false', 'first measure toggled off: ' + firstLabel.slice(0, 60));
  info('measures.counter.after.toggle', await area(0).locator('text=/\\d+ \\/ \\d+ selezionate/').innerText());
  const custom = area(0).getByPlaceholder('Aggiungi misura personalizzata…');
  await custom.fill('Verifica semestrale porte REI del magazzino'); await custom.press('Enter'); await page.waitForTimeout(200);
  check('measures.custom.added', await area(0).locator('text=Verifica semestrale porte REI del magazzino').isVisible(), 'custom measure appended; counter: ' + (await area(0).locator('text=/\\d+ \\/ \\d+ selezionate/').innerText()));
  const tName = await first.evaluate((b) => b.getAttribute('aria-label') || b.getAttribute('aria-labelledby') || b.textContent.trim());
  check('measures.toggle.a11y.name', tName.length > 0, `toggle accessible name: "${tName}" (role=${await first.evaluate((b) => b.getAttribute('role') || b.tagName.toLowerCase())})`);
  const tb = await first.boundingBox();
  check('measures.toggle.size', tb.width >= 24 && tb.height >= 24, `toggle hit area ${Math.round(tb.width)}x${Math.round(tb.height)}px (WCAG 2.5.8 min 24)`);
  await area(0).locator('input[id="areas.0.estintori_presenti"]').fill('4');
  await area(0).locator('input[id="areas.0.idranti_presenti"]').fill('1');
  await area(0).locator('input[id="areas.0.uscite_emergenza"]').fill('2');
  await area(0).locator('textarea[id="areas.0.note"]').fill('Porta REI da verificare');
  check('dirty.badge', await dirtyBadge.isVisible(), '"Modifiche non salvate" badge visible after edits');

  // ---- 7. add / duplicate / validate / remove
  const scrollBefore = await page.evaluate(() => scrollY);
  await page.getByRole('button', { name: 'Aggiungi area' }).click(); await page.waitForTimeout(500);
  info('add.focus', `after "Aggiungi area": scroll ${scrollBefore}→${await page.evaluate(() => scrollY)}, focus on ${await focusId()}, new row top=${Math.round((await header(1).boundingBox())?.y)} (viewport h 900)`);
  check('add.opens.new', JSON.stringify(await expanded()) === '[false,true]', 'the new area opens and the previous one folds: ' + JSON.stringify(await expanded()));
  check('add.focus.first.field', /#areas\.1\.(ambiente_select|nome)$/.test(await focusId()), 'focus lands in the first field of the new area: ' + (await focusId()));
  info('add.newrow', (await rowText(page, 1)).slice(0, 100));
  check('add.newrow.unscored', !/· \d\/9/.test(await rowText(page, 1)) && (await header(1).getByRole('img', { name: 'Compilata' }).count()) === 0 && (await area(1).getByRole('radio', { checked: true }).count()) === 0, 'an added area has no level, no "Compilata" mark and no chosen score');
  check('fold.keeps.level', /Alto · 9\/9/.test(await rowText(page, 0)), 'folded area 1 still shows its level: ' + (await rowText(page, 0)).slice(0, 80));
  await page.locator('select[id="areas.1.ambiente_select"]').selectOption(A1.id);
  await setScore(1, 'inf', 2); await setScore(1, 'si', 2); await setScore(1, 'pi', 1);
  await page.waitForTimeout(300);
  check('area2.band.medio', /Medio · 5\/9/.test(await rowText(page, 1)), 'area 2 = Medio 5/9');
  await area(1).getByRole('button', { name: 'Duplica area' }).click(); await page.waitForTimeout(500);
  check('duplicate.count', (await areaCount()) === 3, 'duplicate creates a third area');
  check('duplicate.opens', JSON.stringify(await expanded()) === '[false,false,true]', 'the copy opens: ' + JSON.stringify(await expanded()));
  const dupScores = await area(2).getByRole('radiogroup').evaluateAll((groups) => groups.map((g) => [...g.querySelectorAll('[role=radio]')].findIndex((r) => r.getAttribute('aria-checked') === 'true') + 1));
  check('duplicate.copies.scores', JSON.stringify(dupScores) === '[2,2,1]', 'the copy takes the three scores of its source: ' + JSON.stringify(dupScores));
  info('duplicate.result', `dup row: ${(await rowText(page, 2)).slice(0, 60)}; name="${await page.locator('input[id="areas.2.nome"]').inputValue()}"; ambiente=${await page.locator('select[id="areas.2.ambiente_select"]').inputValue()}; note copied=${(await page.locator('textarea[id="areas.2.note"]').inputValue()) !== ''}; focus on ${await focusId()}`);
  const est2 = page.locator('input[id="areas.2.estintori_presenti"]');
  await est2.fill('-1'); await page.waitForTimeout(250);
  check('validation.negative', await area(2).locator('text=Inserisci un numero intero non negativo').isVisible(), 'negative estintori shows inline error');
  await est2.fill('1.5'); await page.waitForTimeout(250);
  check('validation.decimal', await area(2).locator('text=Inserisci un numero intero non negativo').isVisible(), 'decimal estintori shows inline error');
  await est2.fill(''); await page.waitForTimeout(250);
  info('validation.empty', 'empty estintori → error visible: ' + (await area(2).locator('text=Inserisci un numero intero non negativo').isVisible()));
  await est2.fill('-1'); await page.waitForTimeout(250);
  const nome2 = page.locator('input[id="areas.2.nome"]');
  await nome2.fill('x'); await nome2.fill(''); await page.waitForTimeout(250);
  check('validation.name.required', await area(2).locator('text=Nome area richiesto').isVisible(), 'empty name shows "Nome area richiesto" after touch');
  info('validation.help.invalid', await page.locator(HELP).first().innerText());
  await shot(page, '08-validation', true);
  // Folding must not hide a problem: the row and the save line keep naming it.
  await header(2).click(); await page.waitForTimeout(300);
  const foldedInvalid = await rowText(page, 2);
  check('fold.keeps.issue', /Manca il nome|Da correggere/.test(foldedInvalid) && !(await area(2).isVisible()), 'folded area with errors keeps its warning: ' + foldedInvalid.slice(0, 80));
  check('fold.save.blocked', (await saveBtn.isDisabled()) && /Prima di salvare: Area 3/.test(await page.locator(HELP).first().innerText()), 'save stays blocked and says where: ' + (await page.locator(HELP).first().innerText()));
  await nome2.evaluate((el) => el.closest('[hidden]') !== null).then((hidden) => check('fold.keeps.mounted', hidden, 'the folded form stays in the page, hidden'));
  await openArea(2);
  await nome2.fill('Deposito');
  check('fold.issue.other', /Da correggere/.test(await rowText(page, 2)), 'with a name, the remaining problem is "Da correggere": ' + (await rowText(page, 2)).slice(0, 80));
  await est2.fill('0'); await page.waitForTimeout(250);
  const dialogsBefore = report.dialogs.length;
  await area(2).getByRole('button', { name: 'Rimuovi' }).click(); await page.waitForTimeout(400);
  const removeDialog = page.getByRole('dialog').filter({ hasText: "Rimuovere l'area?" });
  check('remove.confirm.inapp', (await removeDialog.isVisible().catch(() => false)) && report.dialogs.length === dialogsBefore, `remove asks in an in-app dialog (native dialogs: ${report.dialogs.length - dialogsBefore}): ` + (await removeDialog.innerText().catch(() => '(none)')).replace(/\n+/g, ' / ').slice(0, 160));
  await shot(page, '08b-remove-dialog', false);
  await removeDialog.getByRole('button', { name: 'Annulla' }).click(); await page.waitForTimeout(400);
  check('remove.cancel', (await areaCount()) === 3, 'Annulla keeps the area');
  await area(2).getByRole('button', { name: 'Rimuovi' }).click(); await page.waitForTimeout(400);
  await removeDialog.getByRole('button', { name: 'Rimuovi area' }).click(); await page.waitForTimeout(600);
  check('remove.count', (await areaCount()) === 2, 'area removed → 2 areas');
  info('remove.focus', 'focus after removing the last area: ' + (await focusId()));
  await page.getByRole('button', { name: 'Aggiungi area' }).click(); await page.waitForTimeout(400);
  await page.locator('select[id="areas.2.ambiente_select"]').selectOption(A2.id);
  await page.waitForTimeout(300);
  const help3 = await page.locator(HELP).first().innerText();
  check('area3.unscored.save.blocked', (await saveBtn.isDisabled()) && /Prima di salvare: Area 3 .*\(punteggi incompleti\)/.test(help3), `one unscored area among scored ones keeps the save closed: "${help3}"`);
  await setScore(2, 'inf', 1); await setScore(2, 'si', 1); await setScore(2, 'pi', 1);
  await page.waitForTimeout(300);
  check('area3.band.basso', /Basso · 3\/9/.test(await rowText(page, 2)), 'area 3 scored 1-1-1 by hand reads Basso 3/9: ' + (await rowText(page, 2)).slice(0, 80));
  info('footer.3areas', await page.locator(HELP).first().innerText());

  // ---- 8. save, re-save
  let net0 = report.network.length;
  check('save.enabled', await saveBtn.isEnabled(), 'save enabled once all areas valid');
  await saveBtn.click();
  await page.waitForSelector('text=/Valutazione salvata|Errore salvataggio/', { timeout: 60000 });
  info('save1.message', await page.locator('text=/Valutazione salvata|Errore salvataggio/').first().innerText());
  const calls1 = report.network.slice(net0);
  info('save1.network', calls1.filter((c) => c.url.includes('/api/v1/')).map((c) => `${c.method} …${c.url.split('/').slice(-1)[0].slice(0, 8)}→${c.status}`).join(', ') + ` | session fetches: ${calls1.filter((c) => c.url.includes('/api/auth/session')).length}`);
  check('save1.message.ok', /Valutazione salvata: 3 aree archiviate\./.test(await page.locator('text=/Valutazione salvata|Errore salvataggio/').first().innerText()), 'save message counts the areas');
  check('archived.panel', /3 aree archiviate nel fascicolo\./.test(await resultsPanel.innerText()), 'results panel: ' + (await resultsPanel.innerText()).replace(/\n+/g, ' / ').slice(-90));
  check('dirty.cleared', !(await dirtyBadge.isVisible()), 'dirty badge cleared after save');
  const archived1 = (await api(`/aziende/${AZID}/incendio-valutazioni`, { token })).map((r) => r.nome_area);
  check('archived.order', JSON.stringify(archived1) === JSON.stringify([A0.nome, A1.nome, A2.nome]), 'archived order: ' + archived1.join(' | ') + ` (entered: ${A0.nome}, ${A1.nome}, ${A2.nome})`);
  info('save1.rows', JSON.stringify(await Promise.all([0, 1, 2].map((i) => rowText(page, i)))));
  await shot(page, '09-saved', true);
  net0 = report.network.length;
  await setScore(2, 'si', 2); await page.waitForTimeout(200);
  check('dirty.note.panel', /non sono ancora nel fascicolo/.test(await resultsPanel.innerText()), 'results panel warns that the edits are not in the file yet');
  await saveBtn.click();
  await page.waitForFunction(() => !document.body.innerText.includes('Salvataggio in corso'), null, { timeout: 60000 });
  await page.waitForTimeout(500);
  const calls2 = report.network.slice(net0).filter((c) => c.url.includes('/api/v1/'));
  info('save2.network', `re-save of 3 areas: ${calls2.filter((c) => c.method === 'POST').length} POST, ${calls2.filter((c) => c.method === 'DELETE').length} DELETE, ${calls2.filter((c) => c.method === 'GET').length} GET (${calls2.map((c) => c.status).join(',')})`);
  const rows = await api(`/aziende/${AZID}/incendio-valutazioni`, { token });
  info('api.rows', rows.map((r) => `${r.nome_area || '(null)'}: ${r.livello_rischio} ${r.punteggio_totale}/9 misure=${r.misure_prevenzione === null ? 'NULL' : JSON.stringify(r.misure_prevenzione).slice(0, 50) + '…'} est=${r.estintori_presenti}`).join(' || '));
  info('api.untouched.measures', `${rows.filter((r) => r.misure_prevenzione === null).length} of ${rows.length} rows persist misure_prevenzione=NULL (checklist left at its default); the allegato expands NULL to the canonical list of the band — see backend/tests/test_allegato_incendio_measures.py`);

  // ---- 9. reload / hydration
  await openPage(page); await waitMeasures(page);
  const names = await page.locator('input[id^="areas."][id$=".nome"]').evaluateAll((els) => els.map((e) => e.value));
  check('reload.order.preserved', JSON.stringify(names) === JSON.stringify([A0.nome, A1.nome, A2.nome]), 'order after reload: ' + names.join(' | ') + ` (entered: ${A0.nome}, ${A1.nome}, ${A2.nome})`);
  check('reload.vvf', await banner.isVisible(), 'VVF banner restored on reload');
  check('reload.dirty.clean', !(await dirtyBadge.isVisible()), 'no dirty badge right after load');
  check('reload.all.folded', (await expanded()).every((open) => !open), 'a saved valutazione with several areas opens folded: ' + JSON.stringify(await expanded()));
  const reloadRows = await Promise.all([0, 1, 2].map((i) => rowText(page, i)));
  check('reload.row.levels', /Alto · 9\/9/.test(reloadRows[0]) && /Medio · 5\/9/.test(reloadRows[1]), 'folded rows carry name and level: ' + reloadRows.join(' | '));
  check('reload.archived.clean', /3 aree archiviate nel fascicolo\./.test(await resultsPanel.innerText()), 'results panel after reload: ' + (await resultsPanel.innerText()).replace(/\n+/g, ' / ').slice(-60));
  await shot(page, '10a-reloaded-folded', true);
  const magIdx = Math.max(0, names.indexOf(A0.nome));
  const mag = area(magIdx);
  await openArea(magIdx); await waitMeasures(page);
  check('reload.measures.custom', await mag.locator('text=Verifica semestrale porte REI del magazzino').isVisible(), 'custom measure persisted');
  check('reload.measures.toggle', (await mag.locator('button[aria-pressed]').first().getAttribute('aria-pressed')) === 'false', 'toggled-off measure stays off; counter: ' + (await mag.locator('text=/\\d+ \\/ \\d+ selezionate/').innerText()));
  check('reload.note', (await mag.locator('textarea[id$=".note"]').inputValue()) === 'Porta REI da verificare', 'note persisted');
  check('reload.estintori', (await mag.locator('input[id$=".estintori_presenti"]').inputValue()) === '4', 'estintori persisted');
  check('reload.ambiente.link', (await mag.locator('select').first().inputValue()) === A0.id, 'ambiente link restored');
  await shot(page, '10-reloaded', true);

  // ---- 10. unsaved changes guard
  await mag.locator('textarea[id$=".note"]').fill('MODIFICA NON SALVATA');
  const dBefore = report.dialogs.length;
  await page.locator('nav[aria-label="Breadcrumb"] a', { hasText: 'Valutazioni' }).first().click();
  const guardDialog = page.getByRole('dialog').filter({ hasText: 'Modifiche non salvate' });
  const inAppPrompt = await guardDialog.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
  const nativePrompt = report.dialogs.length > dBefore;
  check('unsaved.guard', inAppPrompt || nativePrompt, `leaving with unsaved edits: in-app prompt=${inAppPrompt}, native prompt=${nativePrompt}, still at ${page.url().replace(BASE, '')}`);
  if (inAppPrompt) {
    await guardDialog.getByRole('button', { name: 'Esci senza salvare' }).click();
    await page.waitForURL('**/assessments', { timeout: 30000 }).catch(() => {});
    info('unsaved.guard.confirm', 'after "Esci senza salvare": ' + page.url().replace(BASE, ''));
  }
  await openPage(page);
  info('unsaved.lost', 'unsaved note text present after returning: ' + ((await page.locator('text=MODIFICA NON SALVATA').count()) > 0));

  // ---- 10b. the measures after a change of level
  // "Magazzino vernici" is Alto (9/9) with a selection of its own: one
  // recommended measure off and one measure added. The lists of the three
  // levels share nothing, so a selection made at one level names no measure
  // of another.
  const canon = Object.fromEntries(await Promise.all(['Basso', 'Medio', 'Alto'].map(async (l) => [l, (await api(`/calculate/fire-measures?livello=${l}`)).misure])));
  const OWN_MEASURE = 'Verifica semestrale porte REI del magazzino';
  const pressedOf = async (text) => { const b = mag.locator('button[aria-pressed]', { hasText: text }).first(); return (await b.count()) ? b.getAttribute('aria-pressed') : null; };
  const statesOf = (list) => Promise.all(list.map(pressedOf));
  const linesOf = (value) => (value ?? '').split('\n').map((m) => m.trim()).filter(Boolean);
  const sameLevel = (saved, level) => String(saved ?? '').toLowerCase() === level.toLowerCase(); // the API answers MEDIO, ALTO
  const savedRow = async () => (await api(`/aziende/${AZID}/incendio-valutazioni`, { token })).find((r) => r.ambiente_id === A0.id);
  const saveNow = async () => { await saveBtn.click(); await page.waitForFunction(() => !document.body.innerText.includes('Salvataggio in corso'), null, { timeout: 60000 }); await page.waitForTimeout(500); };
  await openArea(magIdx); await waitMeasures(page);
  await setScore(magIdx, 'pi', 1); await waitMeasures(page); // 3 + 3 + 1 = 7: Medio
  const medioStates = await statesOf(canon.Medio);
  check('level-change.new.measures.selected', medioStates.every((st) => st === 'true'), `Alto → Medio with a selection of its own: the ${canon.Medio.length} measures of Medio are ${JSON.stringify(medioStates)}`);
  const altoLeft = (await statesOf(canon.Alto)).filter((st) => st !== null).length;
  check('level-change.old.measures.gone', altoLeft === 0, `measures of Alto still in the checklist: ${altoLeft}`);
  check('level-change.own.measure.kept', (await pressedOf(OWN_MEASURE)) === 'true', `the measure the assessor added is ${await pressedOf(OWN_MEASURE)}`);
  const changeNotice = mag.getByRole('status').filter({ hasText: /Medio/ }).first();
  check('level-change.notice', await changeNotice.isVisible().catch(() => false), 'the assessor is told: "' + (await changeNotice.innerText().catch(() => '(nothing)')).replace(/\s+/g, ' ').slice(0, 160) + '"');
  // The measures are two screens below the scores: the notice has to be where
  // the assessor is looking when the level changes, not down there.
  const noticeBox = await changeNotice.boundingBox().catch(() => null);
  const viewH = page.viewportSize().height;
  check('level-change.notice.in.view', !!noticeBox && noticeBox.y >= 0 && noticeBox.y + noticeBox.height <= viewH, `the notice is on screen where the score was changed: ${noticeBox ? `top ${Math.round(noticeBox.y)}, bottom ${Math.round(noticeBox.y + noticeBox.height)} of ${viewH}` : 'not rendered'}`);
  await shot(page, '10b-level-changed', false);
  await saveNow();
  let lvRow = await savedRow();
  check('level-change.saved', sameLevel(lvRow?.livello_rischio, 'Medio') && JSON.stringify(linesOf(lvRow?.misure_prevenzione)) === JSON.stringify([...canon.Medio, OWN_MEASURE]), `saved for the allegato: ${lvRow?.livello_rischio}, ${linesOf(lvRow?.misure_prevenzione).length} measures, ${linesOf(lvRow?.misure_prevenzione).filter((m) => canon.Alto.includes(m)).length} of them from Alto`);

  // A row saved before this was handled can hold another level's measures.
  await api(`/aziende/${AZID}/incendio-valutazioni/${lvRow.id}`, { method: 'PATCH', token, body: { misure_prevenzione: [canon.Basso[0], OWN_MEASURE].join('\n') } });
  await openPage(page); await openArea(magIdx); await waitMeasures(page);
  const staleWarning = mag.getByRole('alert').filter({ hasText: /altro livello/ }).first();
  check('stale.warning', await staleWarning.isVisible().catch(() => false), 'a saved selection with a measure of Basso at Medio is flagged: "' + (await staleWarning.innerText().catch(() => '(nothing)')).replace(/\s+/g, ' ').slice(0, 160) + '"');
  check('stale.saved.untouched', !(await dirtyBadge.isVisible()), 'opening the area does not change what was saved');
  // The row says it too, so the area is found without opening every one.
  const staleRow = await rowText(page, magIdx);
  check('stale.row.note', /Misure da rivedere/.test(staleRow), 'the row of the area carries the note: ' + staleRow.slice(0, 90));
  await staleWarning.scrollIntoViewIfNeeded().catch(() => {}); // the checklist is below the fold
  await shot(page, '10b-stale-warning', false);
  await staleWarning.getByRole('button', { name: /Usa le misure del livello Medio/ }).click().catch(() => {});
  await page.waitForTimeout(300);
  const fixedStates = await statesOf(canon.Medio);
  check('stale.fixed', fixedStates.every((st) => st === 'true') && (await pressedOf(canon.Basso[0])) === null && (await pressedOf(OWN_MEASURE)) === 'true' && !(await staleWarning.isVisible().catch(() => false)), `after the button: Medio ${JSON.stringify(fixedStates)}, the Basso measure ${await pressedOf(canon.Basso[0])}, the assessor's own ${await pressedOf(OWN_MEASURE)}`);
  const fixedRow = await rowText(page, magIdx);
  check('stale.row.note.gone', !/Misure da rivedere/.test(fixedRow), 'once the selection is the level\'s own, the note leaves the row: ' + fixedRow.slice(0, 90));

  // Back to Alto, so the rest of the walkthrough finds the area as it was.
  await setScore(magIdx, 'pi', 3); await waitMeasures(page);
  const altoStates = await statesOf(canon.Alto);
  check('level-change.back.to.alto', altoStates.every((st) => st === 'true') && (await pressedOf(OWN_MEASURE)) === 'true', `Medio → Alto: the measures of Alto are ${JSON.stringify(altoStates)}`);
  await saveNow();
  lvRow = await savedRow();
  check('level-change.back.saved', sameLevel(lvRow?.livello_rischio, 'Alto') && linesOf(lvRow?.misure_prevenzione).every((m) => canon.Alto.includes(m) || m === OWN_MEASURE), `saved again as ${lvRow?.livello_rischio} with ${linesOf(lvRow?.misure_prevenzione).length} measures`);

  // ---- 11. failure states
  await page.route('**/incendio-valutazioni', (route) => route.request().method() === 'GET' ? route.fulfill({ status: 503, contentType: 'text/plain', body: 'Service Unavailable' }) : route.continue());
  await openPage(page);
  const b503 = await page.innerText('body');
  const retryBtn = page.getByRole('button', { name: 'Riprova' });
  check('loadfail.error.visible', /Errore|non disponibil|Riprova/i.test(b503), `503 on saved-rows GET → error shown: ${/Errore|non disponibil|Riprova/i.test(b503)}; Riprova button: ${await retryBtn.isVisible().catch(() => false)}; results panel: ${await resultsPanel.count()}; form areas rendered: ${await areaCount()}; save button rendered: ${await saveBtn.isVisible().catch(() => false)}`);
  await shot(page, '11-load-503', false);
  await page.unroute('**/incendio-valutazioni');
  await page.route('**/calculate/fire-measures*', (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'boom' }));
  await openPage(page); await openArea(0); await waitMeasures(page);
  info('measures.error.copy', 'measures endpoint 500 → shown: "' + (await page.locator('[role="alert"]', { hasText: /Errore/ }).first().innerText().catch(() => '(none)')) + '"');
  await page.unroute('**/calculate/fire-measures*');

  // ---- 12. keyboard + semantics
  await openPage(page); await waitMeasures(page);
  await header(0).focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check('keyboard.row.enter', (await header(0).getAttribute('aria-expanded')) === 'true', 'Enter on a row opens the area');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check('keyboard.row.enter.again', (await header(0).getAttribute('aria-expanded')) === 'false', 'Enter again folds it');
  await openArea(0); await waitMeasures(page);
  await page.locator('input[id="areas.0.nome"]').click();
  const seq = [];
  for (let k = 0; k < 16; k++) {
    await page.keyboard.press('Tab');
    seq.push(await page.evaluate(() => { const e = document.activeElement; const cs = getComputedStyle(e); const ring = cs.boxShadow !== 'none' || cs.outlineStyle !== 'none'; return `${e.tagName.toLowerCase()}:${(e.getAttribute('aria-label') || e.placeholder || e.textContent || e.id || '').trim().replace(/\s+/g, ' ').slice(0, 18)}[${e.matches(':focus-visible') ? 'fv' : '-'}${ring ? '+ring' : ''}]`; }));
  }
  info('keyboard.tab.sequence', seq.join(' → '));
  const g = area(0).getByRole('radiogroup', { name: TITLES.si });
  await g.getByRole('radio').first().click(); await page.keyboard.press('ArrowRight');
  const afterArrow = await g.locator('button').evaluateAll((bs) => bs.map((b) => ({ checked: b.getAttribute('aria-checked'), tab: b.tabIndex, focused: document.activeElement === b })));
  check('keyboard.radiogroup.arrows', afterArrow[1].checked === 'true' && afterArrow[1].focused, 'ArrowRight moves choice and focus to the second option: ' + JSON.stringify(afterArrow));
  check('radiogroup.one.tabstop', afterArrow.filter((b) => b.tab === 0).length === 1, 'the group is one tab stop');
  const roles = await g.locator('button').evaluateAll((bs) => bs.map((b) => `${b.getAttribute('role') || 'button'}/aria-checked=${b.getAttribute('aria-checked')}`));
  check('radiogroup.semantics', roles.every((r) => r.startsWith('radio/')), 'children of role=radiogroup: ' + roles.join(' ; '));
  info('typography.histogram', Object.entries(await page.evaluate(() => { const h = {}; for (const el of document.querySelectorAll('main *')) { if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; const cs = getComputedStyle(el); if (cs.display === 'none') continue; const fs = Math.round(parseFloat(cs.fontSize)); h[fs] = (h[fs] || 0) + 1; } return h; })).sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}px×${v}`).join(', '));

  // ---- 13. axe
  if (process.env.E2E_AXE_PATH && fs.existsSync(process.env.E2E_AXE_PATH)) {
    await page.addScriptTag({ path: process.env.E2E_AXE_PATH });
    report.axe = await page.evaluate(async () => { const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }); return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, samples: v.nodes.slice(0, 3).map((n) => ({ target: n.target.join(' ').slice(0, 120), summary: (n.failureSummary || '').replace(/\n/g, ' ').slice(0, 220) })) })); });
    for (const v of report.axe) check(`axe.${v.id}`, false, `${v.impact}: ${v.help} (${v.nodes} nodes) — ${v.samples[0]?.summary}`);
    if (report.axe.length === 0) check('axe.clean', true, 'no axe violations');
  } else {
    info('axe.skipped', 'set E2E_AXE_PATH to a local axe.min.js to run the accessibility scan');
  }

  // ---- 14. mobile
  const state = await ctx.storageState();
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'it-IT', storageState: state });
  const mp = await mctx.newPage(); wire(mp, 'mobile');
  await mp.goto(PAGE_URL, { waitUntil: 'domcontentloaded' });
  await mp.waitForSelector('h1:has-text("Valutazione Rischio Incendio")', { timeout: 120000 });
  await mp.waitForFunction(() => !document.body.innerText.includes('Caricamento…'), null, { timeout: 120000 });
  await waitMeasures(mp); await mp.waitForTimeout(500);
  const ov = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check('mobile.no.horizontal.overflow', ov.sw <= ov.cw, JSON.stringify(ov));
  await shot(mp, '12-mobile-folded', true);
  await openAreaOn(mp, 0); await waitMeasures(mp);
  const ov2 = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check('mobile.no.horizontal.overflow.open', ov2.sw <= ov2.cw, 'with an area open: ' + JSON.stringify(ov2));
  await shot(mp, '12-mobile-full', true);
  await mp.evaluate(() => window.scrollTo(0, 1400)); await mp.waitForTimeout(400);
  const ms = await mp.evaluate(stickyEval);
  check('mobile.sticky.budget', ms.pinnedPct <= 25, `pinned blocks occupy ${ms.pinnedPct}% of an 844px viewport while scrolled 1400px: ${JSON.stringify(ms)}`);
  await shot(mp, '13-mobile-scrolled', false);
  const targets = await mp.evaluate(() => { const out = []; let total = 0; for (const b of document.querySelectorAll('main button, main a, main select, main input, main textarea')) { const r = b.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue; total++; if (r.width < 24 || r.height < 24) out.push(`${b.tagName.toLowerCase()} "${(b.getAttribute('aria-label') || b.textContent || b.id || '').trim().slice(0, 22)}" ${Math.round(r.width)}x${Math.round(r.height)}`); } return { total, small: [...new Set(out)] }; });
  check('mobile.touch.targets', targets.small.length === 0, `${targets.small.length}/${targets.total} interactive elements under 24px: ` + targets.small.slice(0, 6).join(' ; '));
  const scoreSizes = await areaOf(mp, 0).getByRole('radiogroup').first().getByRole('radio').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; }));
  check('mobile.score.buttons', scoreSizes.length === 3 && scoreSizes.every((b) => b.h >= 40 && b.w === scoreSizes[0].w), 'INF options at 390px, stacked at one width: ' + scoreSizes.map((b) => `${b.w}x${b.h}`).join(', '));
  const saveBox = await mp.getByRole('button', { name: 'Salva valutazione' }).boundingBox();
  info('mobile.save.button', `Salva valutazione at 390px: ${Math.round(saveBox.width)}x${Math.round(saveBox.height)}`);
  await mp.evaluate(() => window.scrollTo(0, 0));
  await shot(mp, '14-mobile-top', false);
  await mctx.close();

  // ---- 15. tablet
  const tctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, locale: 'it-IT', storageState: state });
  const tp = await tctx.newPage(); wire(tp, 'tablet');
  await tp.goto(PAGE_URL, { waitUntil: 'domcontentloaded' });
  await tp.waitForSelector('h1:has-text("Valutazione Rischio Incendio")', { timeout: 120000 });
  await tp.waitForFunction(() => !document.body.innerText.includes('Caricamento…'), null, { timeout: 120000 });
  await waitMeasures(tp); await tp.waitForTimeout(500);
  await openAreaOn(tp, 0); await waitMeasures(tp);
  const tov = await tp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  check('tablet.no.horizontal.overflow', tov.sw <= tov.cw, JSON.stringify(tov));
  await tp.evaluate(() => window.scrollTo(0, 1000)); await tp.waitForTimeout(300);
  info('tablet.sticky', JSON.stringify(await tp.evaluate(stickyEval)));
  await shot(tp, '15-tablet', true);
  await tctx.close();
} catch (e) {
  failed = true;
  console.error('WALKTHROUGH BROKE', e);
  await shot(page, '99-error', true).catch(() => {});
} finally {
  const pageErrors = report.console.filter((c) => c.type === 'pageerror');
  info('console.issues', `${report.console.length} console errors/warnings (${pageErrors.length} uncaught page errors)`);
  for (const c of report.console.slice(0, 8)) console.log('  CONSOLE', c.tag, c.type, c.text.slice(0, 200).replace(/\n/g, ' '));
  const uniq = [...new Map(report.http4xx.map((h) => [h.status + h.url, h])).values()];
  info('http.4xx5xx', uniq.length + ' distinct failing responses: ' + uniq.slice(0, 8).map((h) => `${h.status} ${h.url}`).join(' ; '));
  info('network.session.fetches', `${report.network.filter((n) => n.url.includes('/api/auth/session')).length} calls to /api/auth/session during the run (${report.network.filter((n) => n.url.includes('/api/v1/')).length} API calls)`);
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\n${summary.pass} PASS · ${summary.fail} FAIL · screenshots + report.json in ${OUT}`);
  await browser.close();
  process.exit(failed ? 1 : 0);
}
