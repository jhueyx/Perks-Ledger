// Profit is the last 12 months of claims minus one year of fees (DEV-209).
// Clock: December 27, 2026.
//
//   node --test 'tests/*.test.mjs'

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { a.length ? super(...a) : super(2026, 11, 27, 12); }
  static now() { return new RealDate(2026, 11, 27, 12).getTime(); }
};
const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
globalThis.supabase = { createClient: () => ({ from: () => ({}) }) };
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, dispatchEvent() {} };

let P, S, state;
before(async () => {
  P = await import('../js/periods.js');
  S = await import('../js/storage.js');
  ({ state } = await import('../js/state.js'));
});
beforeEach(() => {
  Object.keys(store).forEach(k => delete store[k]);
  state.DATA = { csr: {}, platinum: {} }; state.redemptionDates = {}; state._feeOverrides = null;
});
const claim = (card, id, pk, year, month) => {
  state.DATA[card][`${id}__${pk}`] = true;
  if (year) state.redemptionDates[`${card}__${id}__${pk}`] = { year, month };
};

test('counts each claim once, in the last 12 months only', () => {
  claim('platinum', 'p_equinox', '2026-annual', 2026, 0);
  assert.equal(P.capturedLast12('platinum'), 300);
  claim('platinum', 'p_equinox', '2025-annual', 2025, 11);
  assert.equal(P.capturedLast12('platinum'), 300);
});

test('the fee date does not change the total', () => {
  claim('platinum', 'p_equinox', '2026-annual', 2026, 0);
  claim('platinum', 'p_resy', '2026-q0', 2026, 1);
  for (const feeMonth of [0, 5, 9, 11]) {
    state._feeOverrides = { platinum: { feeMonth, feeDay: 14 } };
    assert.equal(P.capturedLast12('platinum'), 400);
  }
});

test('marking an old perk today does not count it as new', () => {
  claim('platinum', 'p_lulu', '2025-q3', 2026, 9);
  assert.equal(P.capturedLast12('platinum'), 0);
});

test('claims with no date count from the start of their period', () => {
  claim('csr', 'c_travel', 'feb-2026');
  claim('csr', 'c_travel', 'feb-2025');
  assert.equal(P.capturedLast12('csr'), 300);
});

test('a leftover claim under an old key is not counted twice', () => {
  claim('csr', 'c_travel', 'feb-2026', 2026, 1);
  claim('csr', 'c_travel', '2026-annual', 2026, 1);
  assert.equal(P.capturedLast12('csr'), 300);
});

test('partial amounts, and next year\'s credit used early, count', () => {
  store['perks-partial'] = JSON.stringify({ 'platinum__p_resy__2026-q3': 40 });
  claim('csr', 'c_75k_shops', '2027-annual', 2026, 11);
  assert.equal(P.capturedLast12('platinum'), 40);
  assert.equal(P.capturedLast12('csr'), 250);
});

test('snoozing a perk does not erase money already claimed', () => {
  claim('platinum', 'p_equinox', '2026-annual', 2026, 0);
  store['perks-snoozed'] = JSON.stringify({ platinum__p_equinox: { from: '2026-01', until: '2027-12' } });
  assert.equal(P.capturedLast12('platinum'), 300);
});

test('redeemed points use the same 12 months', () => {
  store['perks-points-redeemed'] = JSON.stringify({ csr: { '2025-11': 5, '2026-0': 10, '2026-11': 20 } });
  assert.equal(S.getPointsRedeemedLast12('csr'), 30);
});

// ── Card-year figures (DEV-210) ────────────────────────────────────────────
const october = () => { state._feeOverrides = { platinum: { feeMonth: 9, feeDay: 14 } }; };

test('card-year total and projection leave out claims from before the fee date', () => {
  october();
  claim('platinum', 'p_equinox', '2026-annual', 2026, 0);
  claim('platinum', 'p_clear', '2026-annual', 2026, 10);
  assert.equal(P.capturedCardYear('platinum'), 219);
  assert.equal(P.getProjectedCapture('platinum'), 219);
});

test('the projection repeats monthly and quarterly claims only', () => {
  october();
  claim('platinum', 'p_resy', '2026-q3', 2026, 9);
  claim('platinum', 'p_clear', '2026-annual', 2026, 10);
  assert.equal(P.getProjectedCapture('platinum'), 219 + 400);   // 3 of 12 months in
});

test('a half-year perk claimed after the card year began still counts', () => {
  state._feeOverrides = { csr: { feeMonth: 4, feeDay: 1 } };
  claim('csr', 'c_stub', '2026-h0', 2026, 2);
  claim('csr', 'c_dining', '2026-h0', 2026, 5);
  assert.equal(P.capturedCardYear('csr'), 150);
});

test('Break-even: card charts match the card sheet, the portfolio covers the calendar year', async () => {
  const V = await import('../js/views.js');
  october();
  state.userCards = ['platinum'];
  claim('platinum', 'p_equinox', '2026-annual', 2026, 0);
  claim('platinum', 'p_clear', '2026-annual', 2026, 10);
  assert.equal(V.breakEvenForCard('platinum').pace.captured, P.capturedCardYear('platinum'));
  assert.deepEqual(V.collectBreakEvenClaims('platinum'), [{ month: 1, amount: 219, once: true }]);
  assert.equal(V.breakEvenForPortfolio().pace.captured, 519);
  claim('platinum', 'p_resy', '2026-q3', 2026, 9);
  claim('platinum', 'p_uber', '2026-m10', 2026, 10);
  assert.ok(Math.abs(V.breakEvenForCard('platinum').pace.projectedTotal - P.getProjectedCapture('platinum')) < 0.01);
});
