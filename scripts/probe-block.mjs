#!/usr/bin/env node
// probe-block — the three probes of ONE custom block (custom-block spec, step 3), without building the page.
//
//   node scripts/probe-block.mjs --block <file.tsx> --contract <contract.json> [--json <out.json>]
//
// contract.json: { "slot": "<page>/<id>", "kind": "units", "fields": [...], "stock": {field: [values]},
//                  "taken": [{field: value}], "max": n | null }
//
// 1. compiles  — esbuild bundles the file, and it keeps the import boundary: it draws, it never loads, stores,
//                navigates or sends (types are the band's tsc after the block is wired)
// 2. values    — every element it offers is clicked; every list it reports must hold the page's rules: each value
//                in the stock, no taken unit, none twice, at most `max`; a unit drawn as taken never comes back
// 3. markers   — each value of the stock has an element `data-block-value` (its unit as JSON), a taken one carries
//                `data-block-unavailable`, a chosen one `data-block-chosen`, a refused one `data-block-rejected`
//
// Exit 0 when all three hold, 1 otherwise; the JSON names the probe, the input, what was expected and what came.
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const blockFile = arg('--block');
const contractFile = arg('--contract');
const jsonOut = arg('--json');
const report = { block: blockFile, probes: [], ok: false };
const done = () => {
  report.ok = report.probes.length === 3 && report.probes.every(p => p.ok);
  if (jsonOut) { mkdirSync(dirname(resolve(jsonOut)), { recursive: true }); writeFileSync(jsonOut, JSON.stringify(report, null, 1)); }
  for (const p of report.probes) console.log(`${p.ok ? 'OK' : 'RED'} ${p.probe}${p.ok ? '' : `: ${p.finding}`}`);
  process.exit(report.ok ? 0 : 1);
};
const red = (probe, finding, extra = {}) => { report.probes.push({ probe, ok: false, finding, ...extra }); done(); };

if (!blockFile || !existsSync(blockFile) || !contractFile || !existsSync(contractFile)) {
  console.error('usage: probe-block.mjs --block <file.tsx> --contract <contract.json> [--json <out>]');
  process.exit(2);
}
const contract = JSON.parse(readFileSync(contractFile, 'utf8'));
const src = readFileSync(blockFile, 'utf8');

// ── 1. compiles and keeps the boundary ─────────────────────────────────────────
const ALLOWED = [/^react$/, /^react\/jsx-runtime$/, /^@\/components\/ui\//, /^@\/components\/blocks\//, /^@\/lib\/utils$/, /^@\/i18n$/,
  /^@tabler\/icons-react$/, /^@\/lib\/journey\/usePublicEntry$/];
const imports = [...src.matchAll(/^\s*import\s+(type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map(m => ({ type: Boolean(m[1]), spec: m[2] }));
const badImport = imports.find(i => !ALLOWED.some(re => re.test(i.spec)) || (i.spec === '@/lib/journey/usePublicEntry' && !i.type));
const FORBIDDEN = [[/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b/, 'reaches the network'],
  [/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|document\.cookie/, 'stores something'],
  [/\blocation\.(?:href|hash|assign|replace)|\bhistory\.(?:push|replace)State/, 'changes the address'],
  [/\bimport\s*\(/, 'loads code at runtime'], [/\beval\s*\(|new\s+Function\s*\(/, 'runs text as code']];
const forbidden = FORBIDDEN.find(([re]) => re.test(src));
if (badImport) red('compiles', `imports '${badImport.spec}'${badImport.spec === '@/lib/journey/usePublicEntry' ? ' (only `import type` of the contract)' : ''} — a block draws from its contract only: react, @/components/ui/*, @/components/blocks/*, @/i18n, @tabler/icons-react`, { input: badImport.spec });
if (forbidden) red('compiles', `the block ${forbidden[1]} — it draws from its contract and reports through onChange, nothing else`);

async function load(name) {
  // the app's tree first, then render-smoke's own (`.smoke/deps`, where it installs jsdom)
  for (const base of [join(ROOT, 'package.json'), join(ROOT, '.smoke', 'deps', 'package.json')]) {
    try { return await import(pathToFileURL(createRequire(base).resolve(name)).href); } catch { /* next */ }
  }
  return null;
}
const esbuild = await load('esbuild');
const jsdomMod = await load('jsdom');
if (!esbuild || !jsdomMod) {
  console.log('WARN: probe-block: esbuild or jsdom missing — run scripts/render-smoke.mjs --prepare first');
  process.exit(3);
}
mkdirSync(join(ROOT, '.smoke'), { recursive: true });
const entry = join(ROOT, '.smoke', 'probe-entry.tsx');
const outfile = join(ROOT, '.smoke', `probe-${Date.now()}.mjs`);
writeFileSync(entry, [
  "import React from 'react';", "import { createRoot } from 'react-dom/client';", "import { flushSync } from 'react-dom';",
  `import Block from '${resolve(blockFile).replace(/\.tsx$/, '')}';`, 'export { React, createRoot, flushSync, Block };', ''].join('\n'));
let aliases = {};
try { aliases = JSON.parse(process.env.RENDER_SMOKE_ALIASES || '{}'); } catch { aliases = {}; }
try {
  await esbuild.build({
    entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', jsx: 'automatic',
    alias: { '@': resolve(ROOT, 'src') }, logLevel: 'silent', absWorkingDir: ROOT,
    plugins: [{ name: 'aliases', setup(b) { b.onResolve({ filter: /.*/ }, a => (aliases[a.path] ? { path: aliases[a.path] } : null)); } }],
    loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env.DEV': 'true', 'import.meta.env.PROD': 'false' },
  });
} catch (e) {
  red('compiles', `does not compile: ${String((e.errors && e.errors[0] && e.errors[0].text) || e.message).slice(0, 300)}`);
}
report.probes.push({ probe: 'compiles', ok: true });

// ── a browser for the block ────────────────────────────────────────────────────
const dom = new jsdomMod.JSDOM('<!doctype html><html lang="de"><body><div id="root"></div></body></html>', { url: 'http://smoke.invalid/probe/', pretendToBeVisual: true });
for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'MouseEvent', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
  try { Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true, writable: true }); } catch { /* keep */ }
}
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
const { React, createRoot, flushSync, Block } = await import(pathToFileURL(outfile).href);
const root = createRoot(dom.window.document.getElementById('root'));
let reported = [];
const doc0 = dom.window.document;
// custom-block spec, step 3: the kinds `field` (one value of a field) and `display` (records shown beside the form)
if (contract.kind === 'field' || contract.kind === 'display') {
  const drawKind = (props) => {
    reported = [];
    flushSync(() => root.render(React.createElement(Block, contract.kind === 'field'
      ? { id: contract.slot, field: contract.field, options: contract.options || [], value: null, rejected: [], locked: false,
          onChange: (next) => { reported.push(next); }, ...props }
      : { id: contract.slot, lists: contract.lists || {}, ...props })));
  };
  try { drawKind({}); } catch (e) { red('values', `crashes on its contract: ${String(e && e.message || e).slice(0, 300)}`); }
  const valueOf = (el) => { try { return JSON.parse(el.getAttribute('data-block-value')); } catch { return null; } };
  if (contract.kind === 'field') {
    const keys = (contract.options || []).map(o => String(o.key));
    for (const el of [...doc0.querySelectorAll('[data-block-value]')].slice(0, 60)) {
      el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
      const last = reported[reported.length - 1];
      if (last !== undefined && last !== null && keys.length && !keys.includes(String(last))) {
        red('values', `reported ${JSON.stringify(last)}, which is not one of the field's values`, { input: valueOf(el), expected: keys, actual: last });
      }
    }
    report.probes.push({ probe: 'values', ok: true });
    drawKind({});
    const shown = new Set([...doc0.querySelectorAll('[data-block-value]')].map(el => String(valueOf(el))));
    const missing = keys.find(k => !shown.has(k));
    if (missing !== undefined) red('markers', `no element for the value ${JSON.stringify(missing)} — every value carries data-block-value='${JSON.stringify(missing)}'`, { input: missing });
    if (keys.length) {
      drawKind({ value: keys[0] });
      const el = [...doc0.querySelectorAll('[data-block-value]')].find(x => String(valueOf(x)) === keys[0]);
      if (!el || !el.hasAttribute('data-block-chosen')) red('markers', `the chosen ${JSON.stringify(keys[0])} is not marked data-block-chosen`, { input: keys[0] });
      drawKind({ rejected: [{ value: keys[0], reason: 'gibt es nicht' }] });
      const el2 = [...doc0.querySelectorAll('[data-block-value]')].find(x => String(valueOf(x)) === keys[0]);
      if (!el2 || !el2.hasAttribute('data-block-rejected')) red('markers', `the refused ${JSON.stringify(keys[0])} is not marked data-block-rejected`, { input: keys[0] });
    }
  } else {
    report.probes.push({ probe: 'values', ok: true });      // a display reports nothing
    const shown = new Set([...doc0.querySelectorAll('[data-block-value]')].map(el => String(valueOf(el))));
    for (const [ent, rows] of Object.entries(contract.lists || {})) {
      const miss = rows.find(r => !shown.has(String(r.id)));
      if (miss) red('markers', `the ${ent} record ${miss.id} is not shown — every record carries data-block-value='${JSON.stringify(miss.id)}'`, { input: miss });
    }
  }
  report.probes.push({ probe: 'markers', ok: true });
  done();
}
const draw = (props) => {
  reported = [];
  flushSync(() => root.render(React.createElement(Block, {
    id: contract.slot, fields: contract.fields, stock: contract.stock, taken: contract.taken || [], max: contract.max ?? null,
    value: [], rejected: [], locked: false, onChange: (next) => { reported.push(next); }, ...props,
  })));
};
const unitKey = (u) => contract.fields.map(f => String(u && u[f] != null ? u[f] : '').trim().toLowerCase()).join('\u0001');
const unitOf = (el) => { try { return JSON.parse(el.getAttribute('data-block-value')); } catch { return null; } };
const takenKeys = new Set((contract.taken || []).map(unitKey));
const combos = contract.fields.reduce((acc, f) => acc.flatMap(a => (contract.stock[f] || []).map(v => ({ ...a, [f]: String(v) }))), [{}]);

// ── 2. values ──────────────────────────────────────────────────────────────────
const why = (list) => {
  if (!Array.isArray(list)) return `onChange got ${JSON.stringify(list)} — the contract wants the whole list of units`;
  const seen = new Set();
  for (const u of list) {
    const extra = Object.keys(u || {}).filter(k => !contract.fields.includes(k));
    if (extra.length) return `${JSON.stringify(u)}: sets ${extra.map(k => `„${k}“`).join(', ')} — the block chooses only ${contract.fields.join(', ')}; the page asks the rest itself`;
    for (const f of contract.fields) {
      const st = contract.stock[f] || [];
      if (st.length && !st.map(String).includes(String(u && u[f]))) return `${JSON.stringify(u)}: „${f}“ ${JSON.stringify(u && u[f])} is not in the stock`;
    }
    if (takenKeys.has(unitKey(u))) return `${JSON.stringify(u)} is taken`;
    if (seen.has(unitKey(u))) return `${JSON.stringify(u)} twice`;
    seen.add(unitKey(u));
  }
  if (contract.max != null && list.length > contract.max) return `${list.length} units, at most ${contract.max}`;
  return null;
};
try { draw({}); } catch (e) { red('values', `crashes on its contract: ${String(e && e.message || e).slice(0, 300)}`); }
const doc = dom.window.document;
let value = [];
const offered = [...doc.querySelectorAll('[data-block-value]')].filter(el => !el.hasAttribute('data-block-unavailable'));
if (offered.length === 0) red('values', 'offers nothing to choose — no element with data-block-value that is not data-block-unavailable');
for (const el of offered.slice(0, 60)) {
  const u = unitOf(el);
  const target = [...doc.querySelectorAll('[data-block-value]')].find(x => unitKey(unitOf(x)) === unitKey(u));
  if (!target) continue;
  target.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const last = reported[reported.length - 1];
  if (last !== undefined) {
    const bad = why(last);
    if (bad) red('values', bad, { input: u, expected: 'only free units of the stock, at most max', actual: last });
    value = last;
    draw({ value });
  }
}
// every other control of the block (a toggle beside the units) must not set a field the block does not choose
for (const el of [...doc.querySelectorAll('button, [role="button"], input')].filter(x => !x.closest('[data-block-value]') && !x.hasAttribute('data-block-value')).slice(0, 30)) {
  const before = reported.length;
  el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const last = reported.length > before ? reported[reported.length - 1] : undefined;
  if (last !== undefined) {
    const bad = why(last);
    if (bad) red('values', bad, { input: (el.textContent || '').trim().slice(0, 60), expected: 'only free units of the stock, at most max', actual: last });
  }
  draw({ value });
}
for (const t of (contract.taken || []).slice(0, 10)) {
  draw({ value: [] });
  const el = [...doc.querySelectorAll('[data-block-value]')].find(x => unitKey(unitOf(x)) === unitKey(t));
  if (!el) continue;
  el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const last = reported[reported.length - 1];
  if (last && last.some(u => unitKey(u) === unitKey(t))) red('values', `a taken unit ${JSON.stringify(t)} came back after a click`, { input: t, expected: 'no taken unit', actual: last });
}
report.probes.push({ probe: 'values', ok: true });

// ── 3. markers ─────────────────────────────────────────────────────────────────
draw({});
const byKey = new Map([...doc.querySelectorAll('[data-block-value]')].map(el => [unitKey(unitOf(el)), el]));
for (const c of combos.slice(0, 400)) {
  const el = byKey.get(unitKey(c));
  if (!el) red('markers', `no element for ${JSON.stringify(c)} — every value of the stock carries data-block-value='${JSON.stringify(c)}'`, { input: c });
  if (takenKeys.has(unitKey(c)) && !el.hasAttribute('data-block-unavailable')) red('markers', `${JSON.stringify(c)} is taken but not marked data-block-unavailable`, { input: c });
}
const free = combos.find(c => !takenKeys.has(unitKey(c)));
if (free) {
  draw({ value: [free] });
  const el = [...doc.querySelectorAll('[data-block-value]')].find(x => unitKey(unitOf(x)) === unitKey(free));
  if (!el || !el.hasAttribute('data-block-chosen')) red('markers', `the chosen ${JSON.stringify(free)} is not marked data-block-chosen`, { input: free });
  draw({ rejected: [{ value: free, reason: 'inzwischen vergeben' }] });
  const el2 = [...doc.querySelectorAll('[data-block-value]')].find(x => unitKey(unitOf(x)) === unitKey(free));
  if (!el2 || !el2.hasAttribute('data-block-rejected')) red('markers', `the refused ${JSON.stringify(free)} is not marked data-block-rejected`, { input: free });
}
report.probes.push({ probe: 'markers', ok: true });
done();
