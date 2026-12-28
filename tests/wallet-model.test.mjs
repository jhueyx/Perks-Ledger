// Year-grid model behind the Wallet home screen (beta).
//
//   node --test 'tests/*.test.mjs'

import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear(),
};
globalThis.supabase = { createClient: () => ({ from: () => ({}) }) };
globalThis.document = { getElementById: () => null, dispatchEvent: () => {} };
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [2026, 11, 27, 12])); }
  static now() { return new RealDate(2026, 11, 27, 12).getTime(); }
};

let M, P, CARDS;
before(async () => {
  M = await import('../js/wallet-model.js');
  P = await import('../js/periods.js');
  ({ CARDS } = await import('../js/cards.js'));
});

const abs = (y, m) => y * 12 + m;
const Y26 = { from: abs(2026, 0), to: abs(2026, 11) };
const Y27 = { from: abs(2027, 0), to: abs(2027, 11) };

// A context for `today`, with claims as "id__pk" and partials as {"id__pk": n}.
function ctx(today, o = {}) {
  const now = abs(today.getFullYear(), today.getMonth());
  const feeMonth = o.feeMonth ?? 4, feeDay = o.feeDay ?? 1;
  const past = today.getMonth() > feeMonth || (today.getMonth() === feeMonth && today.getDate() >= feeDay);
  const cy = today.getFullYear() - (past ? 0 : 1);
  const y = today.getFullYear(), m = today.getMonth();
  const pk = {
    monthly: `${y}-m${m}`, quarterly: `${y}-q${Math.floor(m / 3)}`, 'cal-semi-annual': `${y}-h${m < 6 ? 0 : 1}`,
    'cal-annual': `${y}-annual`, 'cal-annual-overlap': `${y}-annual`, 'feb-annual': `feb-${m >= 1 ? y : y - 1}`,
    annual: `cy-${cy}-${feeMonth}-annual`,
  };
  const used = new Set(o.used), partial = o.partial || {}, unlocked = new Set(o.unlocked);
  return {
    cardKey: o.cardKey || 'x', today, now, feeMonth, feeDay, opened: o.opened ?? -Infinity,
    currentPK: c => pk[c],
    isUsed: (id, k) => used.has(`${id}__${k}`),
    partial: (id, k) => partial[`${id}__${k}`] || 0,
    isUnlocked: (id, k) => unlocked.has(`${id}__${k}`),
    snoozedNow: id => (o.snoozed || []).includes(id),
    snoozedMonth: () => false,
    unavailable: (b, p) => P.isBExpired(b, p) || P.isBNotAvailable(b, p.calY, p),
    amount: P.getBAmount,
    expiryMonth: b => { const e = P.expiryLastMonth(b); return e ? abs(e.y, e.m) : null; },
  };
}
const find = (card, id) => {
  const section = CARDS[card].sections.find(s => s.benefits.some(b => b.id === id));
  return { section, benefit: section.benefits.find(b => b.id === id) };
};
const row = (card, id, win, c) => M.buildRow({ ...find(card, id), ...win, ctx: c });
const states = r => r.blocks.map(b => b.state);
const DEC27 = new RealDate(2026, 11, 27), JAN1 = new RealDate(2027, 0, 1);

test('period keys match the ones the app saves claims under, for every cadence', () => {
  for (const card of ['csr', 'gold', 'platinum']) {
    const months = P.getCardYearMonths(card);
    const from = abs(months[0].y, months[0].m);
    const cadences = ['monthly', 'quarterly', 'cal-semi-annual', 'semi-annual', 'annual', 'feb-annual', 'cal-annual'];
    for (const c of cadences) {
      const mine = new Set(M.periodsBetween(c, from - 12, from + 11, months[0].m).map(x => x.pk));
      for (const p of P.getCardYearPeriods(card, c)) assert.ok(mine.has(p.pk), `${card} ${c}: ${p.pk}`);
    }
  }
});

test('an anniversary perk claimed under its card-year key shows as claimed in the calendar year', () => {
  const r = row('csr', 'c_apple', Y26, ctx(DEC27, { used: ['c_apple__cy-2026-4-annual'] }));
  const b = r.blocks.find(x => x.pk === 'cy-2026-4-annual');
  assert.equal(b.state, 'claimed');
  assert.deepEqual([b.col, b.colEnd], [4, 11], 'May to December, clipped to the window');
});

test('the Feb-Jan credit clips to February through December', () => {
  const r = row('csr', 'c_travel', Y26, ctx(DEC27, { used: ['c_travel__feb-2026'] }));
  const b = r.blocks.find(x => x.pk === 'feb-2026');
  assert.deepEqual([b.state, b.col, b.colEnd], ['claimed', 1, 11]);
});

test('monthly: claimed, missed, open and coming up', () => {
  const r = row('gold', 'g_uber', Y26, ctx(new RealDate(2026, 2, 10), { used: ['g_uber__2026-m0'] }));
  assert.deepEqual(states(r).slice(0, 4), ['claimed', 'missed', 'open', 'future']);
  assert.equal(r.blocks.length, 12);
  assert.equal(r.daysLeft, 21);
});

test('perks that start or end mid-year only show their own months', () => {
  assert.equal(row('csr', 'c_dd_all', Y26, ctx(DEC27)).blocks[0].col, 9, 'starts October');
  assert.equal(row('csr', 'c_dd_restaurant', Y26, ctx(DEC27)).blocks.at(-1).colEnd, 8, 'ends September');
  assert.equal(row('csr', 'c_dd_restaurant', Y26, ctx(DEC27)).current, null);
});

test('December amount applies only to December', () => {
  const r = row('platinum', 'p_uber', Y26, ctx(DEC27, { feeMonth: 9, feeDay: 14 }));
  assert.equal(r.blocks[10].amt, 15);
  assert.equal(r.current.left, 35);
});

test('a partly used credit keeps only the remainder as left', () => {
  const r = row('platinum', 'p_resy', Y26, ctx(DEC27, { feeMonth: 9, feeDay: 14, partial: { 'p_resy__2026-q3': 40 } }));
  assert.deepEqual([r.current.state, r.current.left, r.current.frac], ['partial', 60, 0.4]);
  assert.equal(r.counts, true);
});

test('snoozed perks count toward nothing', () => {
  const r = row('gold', 'g_uber', Y26, ctx(DEC27, { snoozed: ['g_uber'] }));
  assert.equal(r.current.state, 'snoozed');
  assert.equal(r.counts, false);
});

test('a conditional perk can be claimed but is never waiting or missed', () => {
  const r = row('gold', 'g_hotel', Y27, ctx(JAN1));
  assert.deepEqual([r.current.state, r.counts], ['open', false]);
  assert.equal(row('gold', 'g_hotel', Y26, ctx(JAN1)), null, 'last year is not shown as missed');
});

test('four-year perks never show other years as missed', () => {
  const c = ctx(JAN1, { feeMonth: 9, feeDay: 14 });
  assert.equal(row('platinum', 'p_ge', Y26, c), null);
  assert.deepEqual(states(row('platinum', 'p_ge', Y27, c)), ['open']);
});

test('$75K credit: locked, then usable before its own year starts', () => {
  const args = { ...find('csr', 'c_75k_southwest'), ...Y26 };
  const locked = M.buildEarlyUnlockRow({ ...args, ctx: ctx(DEC27) });
  assert.deepEqual([locked.current.state, locked.counts, locked.early], ['locked', false, 2027]);
  const open = M.buildEarlyUnlockRow({ ...args, ctx: ctx(DEC27, { unlocked: ['c_75k__2027-annual'] }) });
  assert.deepEqual([open.current.state, open.counts, open.current.left], ['open', true, 500]);
  assert.equal(open.current.due.getFullYear(), 2027);
  assert.deepEqual([open.current.col, open.current.colEnd], [11, 11]);
});

test('January 1: the new month is open and December stays reachable in last year', () => {
  const c = ctx(JAN1);
  assert.equal(row('gold', 'g_uber', Y27, c).current.pk, '2027-m0');
  assert.equal(row('gold', 'g_uber', Y26, c).blocks.at(-1).pk, '2026-m11');
  assert.equal(row('gold', 'g_uber', Y26, c).current, null);
});

test('between the 1st of the fee month and the fee day, the ending card year is current', () => {
  // Gold renews April 24 here; today is April 10.
  const c = ctx(new RealDate(2027, 3, 10), { feeMonth: 3, feeDay: 24 });
  const s = { cadence: 'annual' }, b = { id: 'z', amount: 50 };
  const r = M.buildRow({ section: s, benefit: b, ...Y27, ctx: c });
  assert.equal(r.current.pk, 'cy-2026-3-annual');
  assert.equal(r.daysLeft, 13, 'ends the day before the fee posts, not in the past');
  assert.equal(r.blocks.find(x => x.pk === 'cy-2027-3-annual').state, 'future');
});

test('months before the card was opened are not missed', () => {
  const r = row('gold', 'g_uber', Y26, ctx(DEC27, { opened: abs(2026, 9) }));
  assert.equal(r.blocks[0].col, 9);
});

test('expiring soon: 14-day cutoff, soonest first, then largest, without dismissed', () => {
  const c = ctx(DEC27, { feeMonth: 9, feeDay: 14 });
  const rows = ['p_uber', 'p_digital', 'p_resy'].map(id => row('platinum', id, Y26, c));
  assert.deepEqual(M.expiringSoon(rows, 14).map(r => r.benefit.id), ['p_resy', 'p_uber', 'p_digital']);
  assert.deepEqual(M.expiringSoon(rows, 14, r => r.benefit.id === 'p_resy').length, 2);
  assert.equal(M.expiringSoon(rows, 3).length, 0);
  assert.equal(M.expiringSoon([row('gold', 'g_uber', Y27, ctx(JAN1))], 14).length, 0);
});

test('summary: total left, card count and what ends next', () => {
  const c = ctx(DEC27, { feeMonth: 9, feeDay: 14, cardKey: 'platinum' });
  const s = M.summarize(['p_uber', 'p_digital'].map(id => row('platinum', id, Y26, c)));
  assert.deepEqual([s.left, s.cards, s.next.left, s.next.daysLeft], [60, 1, 60, 4]);
  assert.deepEqual(M.summarize([]), { left: 0, cards: 0, next: null });
});
