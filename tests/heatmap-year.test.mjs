// The heatmap must not count last year's claims in the new year (DEV-207).
// Renders the real heatmap with the clock set to January 2027. After a renewal:
// tests/heatmap-renewal.test.mjs.
//
//   node --test 'tests/*.test.mjs'

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { a.length ? super(...a) : super(2027, 0, 10, 12); }
  static now() { return new RealDate(2027, 0, 10, 12).getTime(); }
};
const main = { innerHTML: '', classList: { add() {}, remove() {} }, querySelectorAll: () => [], querySelector: () => null, contains: () => false };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.supabase = { createClient: () => ({ from: () => ({}) }) };
globalThis.window = { innerWidth: 1200, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document = { activeElement: null, getElementById: id => (id === 'main' ? main : null), querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, dispatchEvent() {} };

let V, P, state;
before(async () => {
  V = await import('../js/views.js');
  P = await import('../js/periods.js');
  ({ state } = await import('../js/state.js'));
});
beforeEach(() => { state.DATA = { csr: {} }; state.redemptionDates = {}; state.userCards = ['csr']; });

const claim = (id, pk, year, month) => {
  state.DATA.csr[`${id}__${pk}`] = true;
  if (year) state.redemptionDates[`csr__${id}__${pk}`] = { year, month };
};
const claimed = m => window._heatmapMonthDetails[`csr_${m}`]?.totalClaimed ?? 0;
async function draw() {
  V.renderHeatmap();
  await new Promise(r => setTimeout(r, 250));
}

test('last year\'s card-year and February claims stay out of the new year', async () => {
  claim('c_apple', 'cy-2026-4-annual', 2026, 6);
  claim('c_travel', 'feb-2026');
  await draw();
  assert.equal(Array.from({ length: 12 }, (_, m) => claimed(m)).reduce((a, b) => a + b, 0), 0);
});

test('the same perk claimed in January counts in January', async () => {
  claim('c_apple', 'cy-2026-4-annual', 2027, 0);
  await draw();
  assert.equal(claimed(0), 288);
  assert.equal(claimed(11), 0);
});

test('the rule itself', () => {
  assert.equal(P.claimedInEarlierYear(2026, { year: 2026 }, 2027), true);
  assert.equal(P.claimedInEarlierYear(2026, null, 2027), true);
  assert.equal(P.claimedInEarlierYear(2026, { year: 2027 }, 2027), false);
  // A 2027 credit unlocked and used early, in December 2026, is still a 2027 credit.
  assert.equal(P.claimedInEarlierYear(2027, { year: 2026 }, 2027), false);
});
