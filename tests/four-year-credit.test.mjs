// Global Entry / TSA PreCheck is one credit every 4 years, but its claims are
// saved under yearly period keys (DEV-206).
//
//   node --test 'tests/*.test.mjs'

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.supabase = { createClient: () => ({ from: () => ({}) }) };
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, dispatchEvent() {} };

let P, W, state, CARDS, CY, CM;
before(async () => {
  P = await import('../js/periods.js');
  W = await import('../js/wallet-model.js');
  ({ state, CY, CM } = await import('../js/state.js'));
  ({ CARDS } = await import('../js/cards.js'));
});
beforeEach(() => { state.DATA = Object.fromEntries(Object.keys(CARDS).map(k => [k, {}])); });

const benefit = (card, id) => CARDS[card].sections.flatMap(s => s.benefits).find(b => b.id === id);
const cal = y => ({ pk: `${y}-annual`, m: 0, y, calM: 0, calY: y });
const cy = (y, fm) => ({ pk: `cy-${y}-${fm}-annual`, m: fm, y, calM: fm, calY: y, endM: (fm + 11) % 12, endY: y + 1 });
const hidden = (b, p) => P.isBNotAvailable(b, p.calY, p);

test('calendar-year card: hidden for three years after a claim, back in the fourth', () => {
  const b = benefit('platinum', 'p_ge');
  assert.equal(hidden(b, cal(2027)), false);
  state.DATA.platinum['p_ge__2026-annual'] = true;
  assert.deepEqual([2025, 2026, 2027, 2028, 2029, 2030].map(y => hidden(b, cal(y))), [false, false, true, true, true, false]);
});

test('card-year card: still shown as claimed until the card year ends', () => {
  const b = benefit('csr', 'c_ge');
  state.DATA.csr['c_ge__cy-2026-4-annual'] = true;
  assert.deepEqual([2026, 2027, 2028, 2029, 2030].map(y => hidden(b, cy(y, 4))), [false, true, true, true, false]);
  const month = (y, m) => P.isBNotAvailable(b, y, { calY: y, calM: m });
  assert.deepEqual([month(2027, 0), month(2027, 3), month(2027, 4), month(2030, 3), month(2030, 4)], [false, false, true, true, false]);
  // Year-to-date views key card-year perks by calendar year.
  assert.equal(hidden(b, cal(2027)), true);
});

test('un-claiming brings it back, and a claim on one card does not hide another', () => {
  const b = benefit('platinum', 'p_ge');
  state.DATA.platinum['p_ge__2026-annual'] = true;
  assert.equal(hidden(benefit('csr', 'c_ge'), cy(2027, 4)), false);
  state.DATA.platinum['p_ge__2026-annual'] = false;
  assert.equal(hidden(b, cal(2027)), false);
});

test('a year that was itself claimed stays visible, so no recorded money disappears', () => {
  const b = benefit('platinum', 'p_ge');
  state.DATA.platinum['p_ge__2026-annual'] = true;
  state.DATA.platinum['p_ge__2027-annual'] = true;
  assert.equal(hidden(b, cal(2027)), false);
});

test('ordinary yearly perks still come back every year', () => {
  state.DATA.platinum['p_airline__2026-annual'] = true;
  assert.equal(hidden(benefit('platinum', 'p_airline'), cal(2027)), false);
});

test('totals leave it out while it is used up', () => {
  const max = () => P.maxCardYearValue('platinum');
  const before = max();
  state.DATA.platinum[`p_ge__${CY - 2}-annual`] = true;
  assert.ok(max() < before);
  assert.equal(P.isBNotAvailable(benefit('platinum', 'p_ge'), CY), true);
});

test('every "every 4 years" credit is covered', () => {
  const marked = Object.values(CARDS).flatMap(c => c.sections.filter(s => s.fourYear).flatMap(s => s.benefits.map(b => b.id)));
  const described = Object.values(CARDS).flatMap(c => c.sections.flatMap(s => s.benefits)).filter(b => /every 4 years/i.test(b.desc || '')).map(b => b.id);
  assert.deepEqual(marked.sort(), described.sort());
});
