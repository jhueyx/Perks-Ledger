// Year-grid model for the Wallet home screen (beta).
//
// Pure: no DOM, storage or clock. Months are absolute (year*12 + month) so
// spans across a year boundary need no special cases. Everything about the
// user's data comes in through `ctx`; js/wallet-view.js supplies the real one.
//
// Period keys here MUST match the ones claims are saved under. Do not use
// getYTDPeriods() for this: it gives anniversary-based perks a calendar key
// ("2026-annual") where the claim lives under "cy-2026-4-annual".

const SPAN = { monthly: 1, quarterly: 3, 'cal-semi-annual': 6, 'semi-annual': 6 };
const DAY = 86400000;

/** Every period of `cadence` overlapping months from..to. feeMonth is 0-indexed. */
export function periodsBetween(cadence, from, to, feeMonth) {
  const len = SPAN[cadence] || 12;
  const origin = cadence === 'feb-annual' ? 1
    : cadence === 'annual' || cadence === 'semi-annual' ? feeMonth : 0;
  const out = [];
  for (let start = origin + Math.floor((from - origin) / len) * len; start <= to; start += len) {
    const y = Math.floor(start / 12), m = start % 12;
    let pk;
    if (cadence === 'monthly') pk = `${y}-m${m}`;
    else if (cadence === 'quarterly') pk = `${y}-q${m / 3}`;
    else if (cadence === 'cal-semi-annual') pk = `${y}-h${m / 6}`;
    else if (cadence === 'feb-annual') pk = `feb-${y}`;
    else if (cadence === 'annual') pk = `cy-${y}-${feeMonth}-annual`;
    else if (cadence === 'semi-annual') {
      const second = (((start - feeMonth) / 6) % 2 + 2) % 2 === 1;
      const cy = second ? start - 6 : start;
      pk = `cy-${Math.floor(cy / 12)}-${feeMonth}-h${second ? 2 : 1}`;
    } else pk = `${y}-annual`;
    const end = start + len - 1;
    // The shape isBExpired()/isBNotAvailable() read.
    const p = { m, y, pk, calM: m, calY: y };
    if (len > 1 && cadence !== 'quarterly' && !cadence.startsWith('cal-annual')) {
      p.endM = end % 12; p.endY = Math.floor(end / 12);
    }
    out.push({ pk, start, end, p });
  }
  return out;
}

const lastDay = abs => new Date(Math.floor(abs / 12), (abs % 12) + 1, 0);
const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const daysBetween = (a, b) => Math.round((midnight(b) - midnight(a)) / DAY);

// The last day a current period can be used.
function dueDate(period, b, ctx) {
  const exp = ctx.expiryMonth(b);
  let due = lastDay(exp == null ? period.end : Math.min(period.end, exp));
  // A card year is shown as whole months, but it really turns over on the fee
  // day, so early in the fee month the ending year is still the current one.
  if (due < midnight(ctx.today)) {
    due = new Date(Math.floor(period.end / 12), (period.end % 12) + 1, ctx.feeDay - 1);
  }
  return due;
}

/**
 * One perk across the window. Returns null when the perk has nothing to show.
 *
 * block.state: claimed | partial | missed | open | future | locked | snoozed
 * row.current: the block that can be claimed now, if the window reaches it
 * row.counts:  whether row.current adds to "waiting" totals
 */
export function buildRow({ section, benefit: b, from, to, ctx }) {
  const { cadence, fourYear } = section;
  const now = ctx.now;
  const unlock = !!b.unlock;
  const curPK = ctx.currentPK(cadence);
  const near = periodsBetween(cadence, now - 24, now + 24, ctx.feeMonth);
  const curStart = near.find(x => x.pk === curPK)?.start ?? now;

  let periods = periodsBetween(cadence, from, to, ctx.feeMonth);
  // The ending card year can still be current a few days past its last month.
  if (from <= now && now <= to && !periods.some(x => x.pk === curPK)) {
    const c = near.find(x => x.pk === curPK);
    if (c) periods.unshift(c);
  }

  const blocks = [];
  for (const period of periods) {
    const isCur = period.pk === curPK;
    // Like the rest of the app, "available now" is judged by today, not by
    // the month the period opened in.
    const p = isCur ? { calY: Math.floor(now / 12), calM: now % 12, m: now % 12 } : period.p;
    if (ctx.unavailable(b, p)) continue;
    const amt = ctx.amount(b, isCur ? { m: now % 12 } : period.p);
    const used = ctx.isUsed(b.id, period.pk);
    const part = used || !b.partial ? 0 : Math.min(amt, Math.max(0, ctx.partial(b.id, period.pk)));
    const locked = !!b.conditional && !used && !part && !(unlock && ctx.isUnlocked(b.unlock, period.pk));
    if (period.end < ctx.opened && !used && !part) continue;

    let state;
    if (used) state = 'claimed';
    else if (isCur) state = ctx.snoozedNow(b.id) ? 'snoozed' : locked && unlock ? 'locked' : part ? 'partial' : 'open';
    else if (period.start > curStart) state = fourYear ? null : unlock && locked ? 'locked' : 'future';
    else if (part) state = 'partial';
    else if (fourYear || locked) state = null;
    else state = ctx.snoozedMonth(b.id, period.end) ? 'snoozed' : 'missed';
    if (!state) continue;

    blocks.push({
      ...period, state, amt, current: isCur,
      frac: used ? 1 : amt > 0 ? part / amt : 0,
      left: used ? 0 : Math.round((amt - part) * 100) / 100,
      counts: isCur && !locked && (state === 'open' || state === 'partial'),
      due: isCur ? dueDate(period, b, ctx) : null,
    });
  }
  if (!blocks.length) return null;
  return finish({ section, b, blocks, from, to, ctx });
}

/**
 * Credits earned by last year's spend are usable from the moment they unlock,
 * which can be before their own calendar year starts. Gives that early slot
 * its own row, running from now to the end of the window.
 */
export function buildEarlyUnlockRow({ section, benefit: b, from, to, ctx }) {
  const { now } = ctx;
  if (!b.unlock || section.cadence !== 'cal-annual' || now < from || now > to) return null;
  const y = Math.floor(now / 12) + 1;
  const period = { pk: `${y}-annual`, start: now, end: y * 12 + 11, p: { m: 0, y, pk: `${y}-annual`, calM: 0, calY: y } };
  if (ctx.unavailable(b, period.p)) return null;
  const amt = ctx.amount(b, period.p);
  const used = ctx.isUsed(b.id, period.pk);
  const part = used || !b.partial ? 0 : Math.min(amt, Math.max(0, ctx.partial(b.id, period.pk)));
  const open = used || part || ctx.isUnlocked(b.unlock, period.pk);
  const state = used ? 'claimed' : ctx.snoozedNow(b.id) ? 'snoozed' : !open ? 'locked' : part ? 'partial' : 'open';
  const block = {
    ...period, state, amt, current: true, frac: used ? 1 : amt > 0 ? part / amt : 0,
    left: used ? 0 : Math.round((amt - part) * 100) / 100,
    counts: state === 'open' || state === 'partial', due: lastDay(period.end),
  };
  return { ...finish({ section, b, blocks: [block], from, to, ctx }), early: y };
}

function finish({ section, b, blocks, from, to, ctx }) {
  blocks.forEach(x => {
    x.col = Math.max(0, x.start - from);
    x.colEnd = Math.min(11, x.end - from);
    x.visible = x.end >= from && x.start <= to;
  });
  const current = blocks.find(x => x.current) || null;
  return {
    cardKey: ctx.cardKey, benefit: b, section, blocks, current,
    counts: !!current?.counts,
    daysLeft: current?.due ? daysBetween(ctx.today, current.due) : null,
  };
}

/** Rows for one card, still-usable perks first. Order is otherwise the card's own. */
export function buildCardRows({ sections, from, to, ctx }) {
  const rows = [];
  sections.forEach(section => section.benefits.forEach(benefit => {
    const row = buildRow({ section, benefit, from, to, ctx });
    if (row) rows.push(row);
    const early = buildEarlyUnlockRow({ section, benefit, from, to, ctx });
    if (early) rows.push(early);
  }));
  return rows;
}

const bySoonest = (a, b) => a.daysLeft - b.daysLeft || b.current.left - a.current.left;

/** Usable perks ending within `days`, soonest first, then largest. */
export function expiringSoon(rows, days, isDismissed = () => false) {
  return rows.filter(r => r.counts && r.daysLeft <= days && !isDismissed(r)).sort(bySoonest);
}

/** Totals for the headline: what is left, on how many cards, and what ends next. */
export function summarize(rows) {
  const open = rows.filter(r => r.counts && r.current.left > 0).sort(bySoonest);
  const sum = list => Math.round(list.reduce((t, r) => t + r.current.left, 0) * 100) / 100;
  const next = open.filter(r => r.daysLeft === open[0].daysLeft);
  return {
    left: sum(open), cards: new Set(open.map(r => r.cardKey)).size,
    next: open.length ? { left: sum(next), due: next[0].current.due, daysLeft: next[0].daysLeft } : null,
  };
}
