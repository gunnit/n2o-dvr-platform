/**
 * Layout walkthrough of every signed-in screen, on a desktop and a phone
 * viewport. Written for the layout work that followed the audit of
 * 18 Dec 2026 (overflow on phones, small targets, type scale).
 *
 * Like the incendio walkthrough it is an audit probe, not a pass/fail suite:
 * each observation prints as PASS / FAIL / INFO and lands in
 * <out>/report.json beside the screenshots. The process exits non-zero only
 * when the walkthrough itself breaks (server down, login refused).
 *
 * What it checks on every screen:
 *   - the page does not scroll sideways (document.scrollWidth <= viewport);
 *   - no control is smaller than 24x24 CSS px (WCAG 2.2 SC 2.5.8), ignoring
 *     links inside running text;
 *   - no text under 12px;
 *   - no console error, no failed request.
 *
 * Usage (from frontend/, with the API and the app running):
 *
 *   node tests/e2e/layout-walkthrough.mjs --seed
 *       registers a throwaway tenant on E2E_API_URL through the sign-up form,
 *       creates one azienda with three ambienti, then walks every screen as
 *       that tenant. Refused against a non-local API unless
 *       E2E_ALLOW_REMOTE_SEED=1.
 *
 *   E2E_EMAIL=… E2E_PASSWORD=… [E2E_AZIENDA_ID=…] node tests/e2e/layout-walkthrough.mjs
 *       walks as an existing user. Without E2E_AZIENDA_ID the first azienda
 *       of the tenant is used.
 *
 * Optional: E2E_BASE_URL (http://localhost:3000), E2E_API_URL
 * (http://localhost:8000), E2E_OUT_DIR (tests/e2e/out/layout),
 * E2E_CHROMIUM_PATH, E2E_ONLY (comma-separated screen names).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';
const API = process.env.E2E_API_URL || 'http://localhost:8000';
const OUT = path.resolve(process.env.E2E_OUT_DIR || 'tests/e2e/out/layout');
const SEED = process.argv.includes('--seed');
const ONLY = (process.env.E2E_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });

const report = { checks: [], screens: {} };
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
let AZID = process.env.E2E_AZIENDA_ID;
if (SEED) {
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API);
  if (!local && process.env.E2E_ALLOW_REMOTE_SEED !== '1') {
    console.error(`--seed refused: E2E_API_URL=${API} is not local. Set E2E_ALLOW_REMOTE_SEED=1 to seed a throwaway tenant there anyway.`);
    process.exit(2);
  }
  const stamp = Date.now().toString(36);
  EMAIL = `e2e-layout-${stamp}@n2o-e2e.it`;
  PASS = `E2e-Layout-${stamp}!`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'it-IT' });
  const pg = await ctx.newPage();
  await pg.goto(`${BASE}/register`, { waitUntil: 'domcontentloaded' });
  await pg.fill('input[name=full_name]', 'Tester Layout');
  await pg.fill('input[name=email]', EMAIL);
  await pg.fill('input[name=password]', PASS);
  await pg.fill('input[name=confirm_password]', PASS);
  await pg.fill('input[name=organization_name]', 'Studio E2E Layout');
  await Promise.all([pg.waitForURL((u) => !u.pathname.startsWith('/register'), { timeout: 120000 }), pg.click('button[type=submit]')]);
  check('seed.signup', !new URL(pg.url()).pathname.startsWith('/login'), `sign-up form lands on ${new URL(pg.url()).pathname}`);
  await pg.screenshot({ path: path.join(OUT, '00-after-signup.png') });
  await ctx.close();
}
if (!EMAIL || !PASS) { console.error('Set E2E_EMAIL and E2E_PASSWORD, or pass --seed.'); process.exit(2); }
const { access_token: token } = await api('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASS } });
if (SEED) {
  ({ id: AZID } = await api('/aziende', { method: 'POST', token, body: { ragione_sociale: 'Falegnameria Rossi SRL', sede_legale_via: 'Via Roma 1', sede_legale_citta: 'Pozzuolo Martesana', cap_legale: '20060', provincia_legale: 'MI', attivita: 'Lavorazione legno e verniciatura' } }));
  for (const amb of [
    { nome: 'Magazzino vernici', tipo: 'magazzino', superficie_mq: 120 },
    { nome: 'Reparto verniciatura', tipo: 'produzione', superficie_mq: 300 },
    { nome: 'Uffici amministrativi', tipo: 'ufficio', superficie_mq: 80 },
  ]) await api(`/aziende/${AZID}/ambienti`, { method: 'POST', token, body: amb });
  info('seed', `tenant ${EMAIL} / azienda ${AZID} created on ${API}`);
}
if (!AZID) {
  const aziende = await api('/aziende', { token });
  AZID = aziende[0]?.id;
  info('azienda', AZID ? `using the tenant's first azienda ${AZID}` : 'the tenant has no azienda: client screens are skipped');
}

// ---------------------------------------------------------------------------
// Screens.
// ---------------------------------------------------------------------------
const A = AZID;
const SCREENS = [
  ['dashboard', '/dashboard'],
  ['aziende', '/aziende'],
  ['azienda-new', '/aziende/new'],
  ...(A ? [
    ['azienda', `/aziende/${A}`],
    ['azienda-ambienti', `/aziende/${A}?tab=ambienti`],
    ['azienda-persone', `/aziende/${A}?tab=persone`],
    ['azienda-rischi', `/aziende/${A}?tab=rischi`],
    ['azienda-documenti', `/aziende/${A}?tab=documenti`],
    ['azienda-edit', `/aziende/${A}/edit`],
    ['survey', `/survey/${A}`],
    ['assessments-client', `/assessments?azienda=${A}`],
    ['risk', `/assessments/risk/${A}`],
    ['mmc', `/assessments/mmc/${A}`],
    ['vdt', `/assessments/vdt/${A}`],
    ['incendio', `/assessments/incendio/${A}`],
    ['rischio-chimico', `/assessments/rischio-chimico/${A}`],
    ['stress', `/assessments/stress/${A}`],
    ['gestanti', `/assessments/gestanti/${A}`],
    ['biologico', `/assessments/biologico/${A}`],
    ['microclima', `/assessments/microclima/${A}`],
    ['pee', `/assessments/pee/${A}`],
    ['pos', `/assessments/pos/${A}`],
    ['duvri', `/assessments/duvri/${A}`],
    ['haccp', `/assessments/haccp/${A}`],
    ['protocollo-sanitario', `/assessments/protocollo-sanitario/${A}`],
    ['documents-client', `/documents?azienda=${A}`],
  ] : []),
  ['survey-list', '/survey'],
  ['assessments', '/assessments'],
  ['documents', '/documents'],
  ['guida', '/guida'],
  ['billing', '/billing'],
  ['settings', '/settings'],
  ['admin-users', '/admin/users'],
  ['admin-branding', '/admin/branding'],
  ['admin-feedback', '/admin/feedback'],
].filter(([name]) => ONLY.length === 0 || ONLY.includes(name));

const measure = () => {
  const vw = document.documentElement.clientWidth;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) !== 0;
  };
  const describe = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.getAttribute('name') || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  // Controls smaller than 24x24. A link or button inside running text is
  // exempt (SC 2.5.8 "inline"), and so is a native control inside a label
  // that is itself big enough: the label is the target.
  const small = [];
  document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio], summary').forEach((el) => {
    if (!visible(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width >= 24 && r.height >= 24) return;
    if (r.width <= 1 && r.height <= 1) return; // visually hidden (sr-only) input behind a styled control
    const s = getComputedStyle(el);
    if (el.tagName === 'A' && s.display.startsWith('inline')) {
      // Inline in running text when the nearest block ancestor says more than the link does.
      let block = el.parentElement;
      while (block && getComputedStyle(block).display.startsWith('inline')) block = block.parentElement;
      if (block && block.textContent.trim().length > el.textContent.trim().length) return;
    }
    const label = el.closest('label');
    if (label) { const lr = label.getBoundingClientRect(); if (lr.width >= 24 && lr.height >= 24) return; }
    // A pseudo-element may extend the hit area (the `before:absolute before:-inset-*` pattern).
    const before = getComputedStyle(el, '::before');
    if (before.position === 'absolute' && before.content !== 'none') {
      const grow = (v) => (v.startsWith('-') ? Math.abs(parseFloat(v)) : 0);
      const w = r.width + grow(before.left) + grow(before.right);
      const h = r.height + grow(before.top) + grow(before.bottom);
      if (w >= 24 && h >= 24) return;
    }
    small.push(`${describe(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  });
  // Controls under 36px on an assessment screen (DESIGN.md §5). A control in
  // a table row may be 32px. Icon-only buttons fall under the 24px rule
  // above, and so do actions written as a text link (underlined on hover).
  const low = [];
  if (/^\/assessments\/[^/]+\/[^/]+/.test(location.pathname)) {
    document.querySelectorAll('main button, main a[href], main input, main select, main [role=tab], main [role=combobox]').forEach((el) => {
      if (!visible(el)) return;
      const tag = el.tagName;
      if (tag === 'INPUT' && ['checkbox', 'radio', 'file', 'range', 'hidden'].includes(el.getAttribute('type'))) return;
      const r = el.getBoundingClientRect();
      if (r.height >= (el.closest('[role=row], tr') ? 32 : 36)) return;
      if (tag !== 'INPUT' && tag !== 'SELECT' && (el.innerText || '').trim().length <= 1) return;
      if (/underline/.test(String(el.className))) return;
      if (tag === 'A') {
        const cs = getComputedStyle(el);
        const filled = !['rgba(0, 0, 0, 0)', 'transparent'].includes(cs.backgroundColor);
        const bordered = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor !== 'rgba(0, 0, 0, 0)';
        if (!filled && !bordered) return;
      }
      low.push(`${describe(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    });
  }
  // Controls cut off by an ancestor that does not scroll that way. A row of
  // tabs that wraps inside a fixed-height `overflow-y: hidden` list is drawn
  // nowhere and cannot be reached (the stress screen, review of 19 Dec 2026).
  // A control that a scrolling ancestor can bring into view is not cut off:
  // the actions of a wide table inside `overflow-x-auto` are a swipe away,
  // whatever the card around the table clips.
  const clipped = [];
  document.querySelectorAll('main button, main a[href], main input:not([type=hidden]), main select, main textarea, main [role=tab]').forEach((el) => {
    if (!visible(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 && r.height <= 1) return;
    const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
    let scrollsX = false; let scrollsY = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      if (pr.height < 1 || pr.width < 1) return; // a folded section: hidden on purpose
      const cutY = !scrollsY && ['hidden', 'clip'].includes(s.overflowY) && (cy < pr.top || cy > pr.bottom);
      const cutX = !scrollsX && ['hidden', 'clip'].includes(s.overflowX) && (cx < pr.left || cx > pr.right);
      if (cutY || cutX) { clipped.push(describe(el)); return; }
      if (['auto', 'scroll'].includes(s.overflowX) && p.scrollWidth - p.clientWidth > 1) scrollsX = true;
      if (['auto', 'scroll'].includes(s.overflowY) && p.scrollHeight - p.clientHeight > 1) scrollsY = true;
    }
  });
  // A horizontal tab strip that also scrolls a few pixels vertically clips
  // what hangs below the tabs: the underline of the active one.
  const tabStrips = [];
  document.querySelectorAll('main [role=tablist]').forEach((el) => {
    if (!visible(el) || el.getAttribute('aria-orientation') === 'vertical') return;
    if (!['auto', 'scroll'].includes(getComputedStyle(el).overflowY)) return;
    if (el.scrollHeight - el.clientHeight > 1) tabStrips.push(`${describe(el).slice(0, 24)} scrolls ${el.scrollHeight - el.clientHeight}px vertically`);
  });
  // Text sizes.
  const sizes = {};
  let tiny = 0; let texts = 0;
  const tinySamples = [];
  document.querySelectorAll('body *').forEach((el) => {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return;
    if (!visible(el)) return;
    const px = parseFloat(getComputedStyle(el).fontSize);
    texts += 1; sizes[px] = (sizes[px] || 0) + 1;
    if (px < 12) { tiny += 1; if (tinySamples.length < 6) tinySamples.push(`${el.textContent.trim().slice(0, 24)} ${px}px`); }
  });
  const h1 = document.querySelector('main h1');
  const h1s = h1 ? getComputedStyle(h1) : null;
  return {
    path: location.pathname + location.search,
    scrollWidth: document.documentElement.scrollWidth, vw,
    height: document.documentElement.scrollHeight,
    small, low, clipped, tabStrips, tiny, tinySamples, texts, sizes,
    h1: h1 ? { text: h1.textContent.trim().slice(0, 50), size: h1s.fontSize, weight: h1s.fontWeight, family: h1s.fontFamily.split(',')[0] } : null,
  };
};

let broke = false;
try {
  for (const [vpName, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport, locale: 'it-IT', hasTouch: vpName === 'phone', isMobile: vpName === 'phone' });
    const page = await ctx.newPage();
    const errors = []; const failed = [];
    // "Not there" is a normal answer for the optional uploads (tenant logo,
    // presentation photo): the 404 and the browser's console line about it
    // are not defects.
    const optional = (u) => /\/branding\/logo$|\/foto-presentazione$/.test(u.split('?')[0]);
    page.on('console', (m) => { if (m.type() === 'error' && !(/status of 404/.test(m.text()) && optional(m.location().url || ''))) errors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => errors.push(`pageerror ${String(e).slice(0, 300)}`));
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/_next/') && !(r.status() === 404 && optional(r.url()))) failed.push(`${r.status()} ${r.request().method()} ${r.url().replace(API, '').replace(BASE, '').slice(0, 120)}`); });
    page.on('dialog', (d) => d.accept());

    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#email', { timeout: 120000 });
    // Wait until React has taken the form over. A click before that is a
    // plain browser submit: the page comes back empty and the run stops here
    // (it did on 19 Dec 2026, on a busy dev server).
    await page.waitForFunction(() => { const f = document.querySelector('form'); return Boolean(f && Object.keys(f).some((k) => k.startsWith('__reactProps'))); }, null, { timeout: 120000 });
    await page.fill('#email', EMAIL); await page.fill('#password', PASS);
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 120000 }), page.click('button[type=submit]')]);
    await page.waitForLoadState('networkidle').catch(() => {});
    check(`${vpName}.login`, true, `signed in as ${EMAIL}, landed on ${new URL(page.url()).pathname}`);

    for (const [name, route] of SCREENS) {
      errors.length = 0; failed.length = 0;
      await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle', timeout: 180000 }).catch((e) => errors.push(`navigation ${String(e).slice(0, 120)}`));
      await page.waitForTimeout(900);
      // Once-per-session notices (the risk disclaimer) sit above the page.
      const notice = page.getByRole('button', { name: 'Ho letto, procedo' });
      if (await notice.count()) { await notice.first().click().catch(() => {}); await page.waitForTimeout(300); }
      const m = await page.evaluate(measure);
      const id = `${vpName}.${name}`;
      report.screens[id] = { ...m, errors: [...errors], failed: [...failed] };
      await page.screenshot({ path: path.join(OUT, `${vpName}-${name}.png`), fullPage: true });
      check(`${id}.overflow`, m.scrollWidth <= m.vw + 1, `scrollWidth ${m.scrollWidth} on a ${m.vw}px viewport`);
      check(`${id}.targets`, m.small.length === 0, m.small.length ? `${m.small.length} under 24px: ${m.small.slice(0, 6).join(' | ')}` : 'every control is at least 24x24');
      if (/^\/assessments\/[^/]+\/[^/]+/.test(route)) check(`${id}.controls`, m.low.length === 0, m.low.length ? `${m.low.length} under 36px: ${m.low.slice(0, 6).join(' | ')}` : 'buttons and fields are at least 36px (32px in a table row)');
      check(`${id}.reachable`, m.clipped.length === 0 && m.tabStrips.length === 0, m.clipped.length || m.tabStrips.length ? `${m.clipped.length} cut off: ${[...m.clipped.slice(0, 6), ...m.tabStrips].join(' | ')}` : 'no control is cut off by its container');
      check(`${id}.text`, m.tiny === 0, m.tiny ? `${m.tiny} of ${m.texts} texts under 12px: ${m.tinySamples.join(' | ')}` : `${m.texts} texts, none under 12px`);
      check(`${id}.console`, errors.length === 0, errors.length ? errors.slice(0, 3).join(' | ') : 'no console errors');
      check(`${id}.requests`, failed.length === 0, failed.length ? failed.slice(0, 4).join(' | ') : 'no failed requests');
      if (m.h1) info(`${id}.h1`, `"${m.h1.text}" ${m.h1.size}/${m.h1.weight} ${m.h1.family}, page ${m.height}px tall`);
    }
    await ctx.close();
  }
} catch (e) {
  broke = true;
  console.error('WALKTHROUGH BROKE:', e);
} finally {
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ summary, ...report }, null, 1));
  console.log(`\n${summary.pass} pass, ${summary.fail} fail → ${path.join(OUT, 'report.json')}`);
}
process.exit(broke ? 1 : 0);
