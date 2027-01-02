// The Wells Fargo airline credit resets on the card anniversary, not January 1.
//
//   node --test 'tests/*.test.mjs'

import { test, before } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.supabase = { createClient: () => ({ from: () => ({}) }) };
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, dispatchEvent() {} };

const CARD = 'wf_premier_autograph';
let P, S, state, CARDS, CY, CM, CD;
before(async () => {
  P = await import('../js/periods.js');
  S = await import('../js/storage.js');
  ({ state, CY, CM, CD } = await import('../js/state.js'));
  ({ CARDS } = await import('../js/cards.js'));
  state.DATA = { [CARD]: {} };
  state._feeOverrides = { [CARD]: { feeMonth: 5, feeDay: 1 } };
});

const section = id => CARDS[CARD].sections.find(s => s.benefits.some(b => b.id === id));

test('airline credit runs June to May on a card with a June 1 fee date', () => {
  const ps = P.getCardYearPeriods(CARD, section('wfpa_airline').cadence);
  const start = CM > 5 || (CM === 5 && CD >= 1) ? CY : CY - 1;
  assert.equal(ps.length, 1);
  assert.equal(ps[0].pk, `cy-${start}-5-annual`);
  assert.deepEqual([ps[0].calM, ps[0].calY, ps[0].endM, ps[0].endY], [5, start, 4, start + 1]);
});

test('a claim this card year still counts after January 1', () => {
  const pk = P.getCurrentPK(CARD, section('wfpa_airline').cadence);
  state.DATA[CARD][`wfpa_airline__${pk}`] = true;
  assert.equal(S.isUsed(CARD, 'wfpa_airline', P.getCurrentPK(CARD, section('wfpa_airline').cadence)), true);
  assert.equal(pk.startsWith('cy-'), true);
});

test('Global Entry on the same card is unchanged', () => {
  assert.equal(section('wfpa_ge').cadence, 'cal-annual');
});
