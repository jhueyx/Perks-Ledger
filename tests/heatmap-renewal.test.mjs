// Claims made earlier this year must stay on the heatmap after the card renews
// (DEV-208). Clock: June 2027. Sapphire Reserve renews in May.
//
//   node --test 'tests/*.test.mjs'

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { a.length ? super(...a) : super(2027, 5, 10, 12); }
  static now() { return new RealDate(2027, 5, 10, 12).getTime(); }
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

const total = () => Array.from({ length: 12 }, (_, m) => claimed(m)).reduce((a, b) => a + b, 0);

test('claims from the period that just ended stay in the month they were made', async () => {
  claim('c_apple', 'cy-2026-4-annual', 2027, 1);
  claim('c_travel', 'feb-2026', 2027, 0);
  await draw();
  assert.equal(claimed(1), 288);
  assert.equal(claimed(0), 300);
  assert.equal(total(), 588);
});

test('claims from last year, or with no date, stay out', async () => {
  claim('c_apple', 'cy-2026-4-annual', 2026, 7);
  claim('c_travel', 'feb-2026');
  await draw();
  assert.equal(total(), 0);
});

test('an old period marked after it ended is not a claim from this year', async () => {
  claim('c_apple', 'cy-2026-4-annual', 2027, 5);
  await draw();
  assert.equal(total(), 0);
});

test('a perk used in both card years this year counts twice', async () => {
  claim('c_apple', 'cy-2026-4-annual', 2027, 1);
  claim('c_apple', 'cy-2027-4-annual', 2027, 5);
  await draw();
  assert.deepEqual([claimed(1), claimed(5)], [288, 288]);
});

test('Global Entry claimed before the renewal still shows while it is used up', async () => {
  claim('c_ge', 'cy-2026-4-annual', 2027, 2);
  await draw();
  assert.equal(claimed(2), 120);
});
