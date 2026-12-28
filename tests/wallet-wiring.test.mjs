// The Wallet beta switch: routing, isolation from classic, and undo.
//
//   node --test 'tests/*.test.mjs'

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const store = new Map(), events = [];
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.supabase = { createClient: () => ({ from: () => ({}) }) };
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document = {
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, dispatchEvent: e => events.push(e.detail),
};
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o.detail; } };

let D, S, P, state, CARDS;
before(async () => {
  D = await import('../js/design.js');
  await import('../js/views.js');
  S = await import('../js/storage.js');
  P = await import('../js/periods.js');
  ({ state } = await import('../js/state.js'));
  ({ CARDS } = await import('../js/cards.js'));
});
beforeEach(() => { store.clear(); events.length = 0; });

test('classic is the default and its routes are untouched', () => {
  assert.equal(D.walletOn(), false);
  for (const v of [...D.HOME_VIEWS, 'net-value', 'settings']) assert.equal(D.resolveHome(v), v);
  assert.equal(D.resolveHome('wallet'), 'all-cards');
});

test('with the beta on, every home destination opens Wallet and nothing else does', () => {
  D.setWalletOn(true);
  for (const v of D.HOME_VIEWS) assert.equal(D.resolveHome(v), 'wallet');
  for (const v of ['net-value', 'digest', 'badges', 'settings', 'more']) assert.equal(D.resolveHome(v), v);
  D.setWalletOn(false);
  assert.equal(store.has(D.DESIGN_KEY), false);
});

test('Wallet is dispatched, routed, and started at sign-in', () => {
  assert.ok(src('js/views.js').includes("state.activeView==='wallet'"));
  const main = src('js/main.js');
  assert.ok(main.includes("primary==='wallet'"));
  assert.ok(main.includes('primary=resolveHome(primary)'));
  assert.ok(main.includes("if(walletOn()) setActiveView('wallet'); else render();"));
});

test('the switch is per device: it never reaches the sync payload', () => {
  assert.ok(!src('js/storage.js').includes('perks-design'));
  assert.ok(!src('js/storage.js').includes('perks-wallet'));
});

test('note saves redraw the view on screen, not always classic', () => {
  assert.ok(!/closeNoteModal\(\);\s*renderCurrent\(\)/.test(src('js/main.js')));
});

test('wallet.css cannot touch classic: every selector is scoped', () => {
  const css = src('css/wallet.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const loose = [...css.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim())
    .filter(s => !s.startsWith('@'))
    .flatMap(s => s.replace(/:is\([^)]*\)/g, '').split(','))
    .map(s => s.trim()).filter(s => s && !/^(\.w-|\.wallet\b|\[data-(screen|design)="wallet"\])/.test(s));
  assert.deepEqual(loose, []);
});

test('undoing a partial perk can restore the earlier amount', () => {
  state.DATA = Object.fromEntries(Object.keys(CARDS).map(k => [k, {}]));
  const resy = CARDS.platinum.sections.flatMap(s => s.benefits).find(b => b.id === 'p_resy');
  const pk = '2026-q3', got = () => P.capturedAmt('platinum', resy, pk, 100);
  S.setPartialUsed('platinum', 'p_resy', pk, 40);
  S.setPartialUsed('platinum', 'p_resy', pk, 100);
  const { prevPartial, action } = events.at(-1);
  assert.deepEqual([action, prevPartial, got()], ['used', 40, 100]);
  S.setPartialUsed('platinum', 'p_resy', pk, prevPartial);
  assert.equal(got(), 40);
  assert.equal(S.isUsed('platinum', 'p_resy', pk), false);
  assert.ok(src('js/main.js').includes('prevPartial!==undefined) setPartialUsed(cardKey,id,pk,prevPartial)'));
});

test('the theme covers every page while the beta is on, and none when it is off', () => {
  const attrs = new Map();
  document.documentElement = {
    setAttribute: (k, v) => attrs.set(k, v), removeAttribute: k => attrs.delete(k), getAttribute: k => attrs.get(k) ?? null,
  };
  D.setWalletOn(true);
  D.applyScreen('net-value');
  assert.deepEqual([...attrs], [['data-design', 'wallet']]);
  D.applyScreen('wallet');
  assert.equal(attrs.get('data-screen'), 'wallet');
  D.setWalletOn(false);
  D.applyScreen('all-cards');
  assert.equal(attrs.size, 0);
});
