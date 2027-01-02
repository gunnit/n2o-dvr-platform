/**
 * Walkthrough of Rischio Biologico when its saved valutazioni cannot be read.
 *
 * The fault it was written for (Jan 2027): a failed read of the saved rows was
 * ignored. The screen opened with the sector's standard agenti and DPI as if
 * nothing had been saved, kept them in the browser's draft so that they stayed
 * after the connection came back, and the next save wrote them over the
 * operator's own lists.
 *
 * Like the other walkthroughs it is a probe: each observation prints as PASS /
 * FAIL and lands in <out>/report.json. It exits non-zero only when the
 * walkthrough itself breaks. Failures are simulated in the browser; the API is
 * never asked to fail.
 *
 * It registers a throwaway tenant, so it only runs against a local API.
 *
 * Usage (from frontend/, with the API and the app running):
 *
 *   node tests/e2e/biologico-load-walkthrough.mjs --seed
 *
 * Optional: E2E_BASE_URL (http://localhost:3000), E2E_API_URL
 * (http://localhost:8000), E2E_OUT_DIR (tests/e2e/out/biologico-load),
 * E2E_CHROMIUM_PATH.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const API = process.env.E2E_API_URL || 'http://localhost:8000';
const OUT = path.resolve(process.env.E2E_OUT_DIR || 'tests/e2e/out/biologico-load');
if (!process.argv.includes('--seed') || !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API)) {
  console.error('This walkthrough seeds its own tenant: pass --seed, with E2E_API_URL on this machine.');
  process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });

const report = [];
function check(id, ok, detail) { report.push({ id, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} :: ${detail}`); }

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

const stamp = Date.now().toString(36);
const EMAIL = `e2e-biologico-${stamp}@n2o-e2e.it`;
const PASS = `E2e-Biologico-${stamp}!`;
const OWN_DPI = 'DPI di prova scritto a mano';
const SAVED_ROWS = /\/biologico-valutazioni$/;

const browser = await chromium.launch(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {});
let broke = false;
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'it-IT' })).newPage();
  await page.goto(`${BASE}/register`, { waitUntil: 'networkidle' });
  await page.fill('input[name=full_name]', 'Tester Biologico');
  await page.fill('input[name=email]', EMAIL);
  await page.fill('input[name=password]', PASS);
  await page.fill('input[name=confirm_password]', PASS);
  await page.fill('input[name=organization_name]', 'Studio E2E Biologico');
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/register'), { timeout: 60000 }), page.click('button[type=submit]')]);
  await page.waitForLoadState('networkidle');

  const { access_token: token } = await api('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASS } });
  const company = async (ragione_sociale) => (await api('/aziende', {
    method: 'POST',
    token,
    body: {
      ragione_sociale, partita_iva: '12345678903', codice_ateco: '56.10', sede_legale_via: 'Via Roma 1',
      sede_legale_citta: 'Milano', cap_legale: '20100', provincia_legale: 'MI', attivita: 'Ristorazione', email: 'info@example.com',
    },
  })).id;
  const savedId = await company('Probe Biologico SRL');
  const emptyId = await company('Probe Vuota SRL');
  await api(`/aziende/${savedId}/biologico-valutazioni`, {
    method: 'POST',
    token,
    body: {
      settore: 'alimentare',
      livello_rischio: 'BASSO',
      agenti_identificati: [{ nome: 'Agente di prova', gruppo: '2', via: 'contatto', patologia: 'p', sintomi: 's', cura: 'c' }],
      dpi_richiesti: [{ descrizione: OWN_DPI }],
    },
  });
  const savedDpi = async () => (await api(`/aziende/${savedId}/biologico-valutazioni`, { token }))[0].dpi_richiesti.map((d) => d.descrizione);

  const saveButton = page.getByRole('button', { name: 'Salva valutazione' });
  const alert = page.getByRole('alert').filter({ hasText: 'Non è stato possibile caricare' });
  // Inputs and textareas hold the lists, so innerText alone would miss them.
  const onScreen = (text) => page.evaluate((t) => document.body.innerText.includes(t)
    || [...document.querySelectorAll('input,textarea')].some((el) => el.value.includes(t)), text);
  const draft = (id) => page.evaluate((k) => localStorage.getItem(k), `biologico-draft-${id}`);
  const open = (id) => page.goto(`${BASE}/assessments/biologico/${id}`, { waitUntil: 'networkidle' });

  for (const [name, fail] of [
    ['http500', (route) => route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"detail":"simulato"}' })],
    ['offline', (route) => route.abort()],
  ]) {
    await page.evaluate(() => localStorage.clear());
    await page.route(SAVED_ROWS, (route) => (route.request().method() === 'GET' ? fail(route) : route.continue()));
    await open(savedId);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    check(`${name}.says.so`, (await alert.count()) === 1, `error messages on screen: ${await alert.count()}`);
    check(`${name}.no.save`, (await saveButton.count()) === 0, `save buttons on screen: ${await saveButton.count()}`);
    check(`${name}.no.draft`, (await draft(savedId)) === null, `browser draft: ${(await draft(savedId)) === null ? 'none' : 'written'}`);

    await page.unroute(SAVED_ROWS);
    if (await alert.count()) {
      await page.getByRole('button', { name: 'Riprova' }).click();
      await saveButton.waitFor({ timeout: 15000 });
      await page.waitForLoadState('networkidle');
    } else {
      await open(savedId);
    }
    await page.waitForTimeout(300);
    check(`${name}.recovers`, await onScreen(OWN_DPI), `the operator's own DPI on screen after the connection is back: ${await onScreen(OWN_DPI)}`);
    await saveButton.click();
    await page.getByText('Valutazione salvata').waitFor({ timeout: 15000 });
    check(`${name}.save.keeps.lists`, (await savedDpi()).includes(OWN_DPI), `DPI stored after a save: ${(await savedDpi()).join(' | ').slice(0, 120)}`);
    // Put the row back for the next round, whatever the save did to it.
    await api(`/aziende/${savedId}/biologico-valutazioni`, { method: 'POST', token, body: { settore: 'alimentare', livello_rischio: 'BASSO', dpi_richiesti: [{ descrizione: OWN_DPI }] } });
  }

  // The sector checklist fails instead: there is no score to save, and the
  // save used to go through as "BASSO" with empty lists.
  await page.evaluate(() => localStorage.clear());
  await page.route(/\/calculate\/biologico-checklist/, (route) => route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"detail":"simulato"}' }));
  await open(savedId);
  await page.screenshot({ path: path.join(OUT, 'checklist.png'), fullPage: true });
  check('checklist.no.save', (await saveButton.count()) === 1 && await saveButton.isDisabled(), `save button disabled: ${await saveButton.isDisabled()}`);
  if (await saveButton.isEnabled()) {
    await saveButton.click();
    await page.getByText('Valutazione salvata').waitFor({ timeout: 15000 });
  }
  check('checklist.keeps.lists', (await savedDpi()).includes(OWN_DPI), `DPI stored: ${(await savedDpi()).join(' | ') || 'none'}`);
  await page.unroute(/\/calculate\/biologico-checklist/);
  const retry = page.getByRole('button', { name: 'Riprova' });
  if (await retry.count()) { await retry.click(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300); }
  check('checklist.recovers', await saveButton.isEnabled() && await onScreen(OWN_DPI), `after "Riprova": save enabled ${await saveButton.isEnabled()}, own DPI on screen ${await onScreen(OWN_DPI)}`);

  // A company with nothing saved is not an error: the form opens on the
  // sector's standard lists.
  await page.evaluate(() => localStorage.clear());
  await open(emptyId);
  check('empty.opens', (await saveButton.count()) === 1 && (await alert.count()) === 0, `save buttons ${await saveButton.count()}, error messages ${await alert.count()}`);
} catch (err) {
  broke = true;
  console.error(err);
} finally {
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`${report.filter((r) => r.ok).length} pass, ${report.filter((r) => !r.ok).length} fail`);
}
process.exit(broke ? 1 : 0);
