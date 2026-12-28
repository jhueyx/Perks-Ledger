// Wallet home screen (beta): card row, "Expiring soon", and a year grid.
// Date logic lives in wallet-model.js; saving goes through storage.js.

import { CARDS, CARD_LABELS, MONTHS, MONTHS_FULL } from './cards.js';
import { state, CY, CM, NOW, escapeHtml } from './state.js';
import {
  isUsed, toggle, bName, bDesc, getPartialUsed, setPartialUsed, getBenefitTotal, getNote,
  isCredited, toggleCredited, isSkipped, isGloballySnoozed, isMonthSnoozed, getSnoozedUntil,
  setSnoozedBenefit, isUnlocked, getUnlockedAt, setUnlocked, getCardFeeMonth, getCardFeeDay,
} from './storage.js';
import {
  getCardYearStart, getCardYearPeriods, getCurrentPK, getBAmount, getFee, isBExpired,
  isBNotAvailable, expiryLastMonth, calcStats, isPCurrent, getStreak,
} from './periods.js';
import { buildCardRows, expiringSoon, summarize } from './wallet-model.js';
import { getVisibleCardKeys, set, haptic, checkAllClaimed } from './views.js';

const SOON_DAYS = 14, SOON_SHOWN = 3;
const MODE_KEY = 'perks-wallet-year';           // per device: 'card' or absent
const NOW_ABS = CY * 12 + CM;
const ui = { all: false, offset: 0, soonOpen: false, picked: false, panel: null, opener: null };

const money = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const whole = n => money(Math.round(n));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const day = d => `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === CY ? '' : `, ${d.getFullYear()}`}`;
const longDay = d => `${MONTHS_FULL[d.getMonth()]} ${d.getDate()}${d.getFullYear() === CY ? '' : `, ${d.getFullYear()}`}`;
const inDays = n => n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `${n} days from now`;
const mon = a => `${MONTHS[a % 12]} ${Math.floor(a / 12)}`;
const TICK = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
const STATE_TEXT = { claimed: 'Claimed', partial: 'Partly used', missed: 'Missed', open: 'Open now', future: 'Coming up', locked: 'Locked', snoozed: 'Snoozed' };

const cardYear = () => { try { return localStorage.getItem(MODE_KEY) === 'card'; } catch (e) { return false; } };

// ── Reading the user's data ────────────────────────────────────────────────
function ctxFor(cardKey) {
  const meta = state.cardMeta?.[cardKey] || {};
  const openedYear = meta.openedYear ?? CARDS[cardKey].openedYear;
  return {
    cardKey, today: NOW, now: NOW_ABS,
    feeMonth: getCardFeeMonth(cardKey), feeDay: getCardFeeDay(cardKey),
    opened: openedYear ? openedYear * 12 + (meta.openedMonth ?? 0) : -Infinity,
    currentPK: c => getCurrentPK(cardKey, c),
    isUsed: (id, pk) => isUsed(cardKey, id, pk),
    partial: (id, pk) => getPartialUsed(cardKey, id, pk),
    isUnlocked: (id, pk) => isUnlocked(cardKey, id, pk),
    snoozedNow: id => isGloballySnoozed(cardKey, id),
    snoozedMonth: (id, a) => isMonthSnoozed(cardKey, id, Math.floor(a / 12), a % 12),
    unavailable: (b, p) => isBExpired(b, p) || isBNotAvailable(b, p.calY, p),
    amount: getBAmount,
    expiryMonth: b => { const e = expiryLastMonth(b); return e ? e.y * 12 + e.m : null; },
  };
}
function windowFor(cardKey) {
  let from = (CY + ui.offset) * 12;
  if (cardYear()) { const s = getCardYearStart(cardKey, CY); from = (s.year + ui.offset) * 12 + s.month; }
  return { from, to: from + 11 };
}
const rowsFor = (cardKey, win) => buildCardRows({ sections: CARDS[cardKey].sections, ...win, ctx: ctxFor(cardKey) });
const nowRows = cardKey => rowsFor(cardKey, { from: CY * 12, to: CY * 12 + 11 });
const nameOf = (r, y) => bName(r.cardKey, r.benefit, r.early || y || CY) + (r.early ? ` (${r.early})` : '');

// The oldest year holding a claim, so back-navigation stops somewhere useful.
function firstYear() {
  let y = CY;
  getVisibleCardKeys().forEach(k => Object.entries(state.DATA[k] || {}).forEach(([key, v]) => {
    const m = v && /__(?:cy-|feb-)?(\d{4})-?/.exec(key);
    if (m) y = Math.min(y, +m[1]);
  }));
  return y;
}
function captured(cardKey) {
  return calcStats(cardKey, c => getCardYearPeriods(cardKey, c), isPCurrent).captured;
}

// ── HTML ───────────────────────────────────────────────────────────────────
// data-k names a control so focus can return to it after a redraw.
const act = (a, k, extra = '') => `data-w="${a}" data-k="${escapeHtml(k)}" ${extra}`;
const ids = (r, pk) => `data-card="${r.cardKey}" data-id="${r.benefit.id}" data-pk="${pk}"`;

function claimButton(r, where, name) {
  const c = r.current;
  if (!c) return '';
  const k = `claim-${where}-${r.cardKey}-${r.benefit.id}-${c.pk}`;
  const label = escapeHtml(`${name}, ${CARD_LABELS[r.cardKey]}`);
  if (c.state === 'claimed') return `<button type="button" class="w-claim is-on" ${act('claim', k, ids(r, c.pk))} aria-pressed="true" aria-label="Mark unused: ${label}">${TICK}</button>`;
  if (c.state === 'locked' || c.state === 'snoozed') return `<button type="button" class="w-claim is-quiet" ${act('panel', k, ids(r, c.pk))} aria-label="${STATE_TEXT[c.state]}, open details: ${label}">${STATE_TEXT[c.state]}</button>`;
  return `<button type="button" class="w-claim" ${act('claim', k, ids(r, c.pk))} aria-pressed="false" aria-label="Claim: ${label}">Claim</button>`;
}

function periodText(b) {
  const len = b.end - b.start + 1;
  if (len === 1) return mon(b.start);
  return Math.floor(b.start / 12) === Math.floor(b.end / 12)
    ? `${MONTHS[b.start % 12]} to ${mon(b.end)}` : `${mon(b.start)} to ${mon(b.end)}`;
}

function trackHTML(r, win) {
  const vis = r.blocks.filter(b => b.visible);
  const n = NOW_ABS - win.from;
  const spoken = vis.filter(b => b.state !== 'future').map(b => `${periodText(b)}: ${STATE_TEXT[b.state].toLowerCase()}`).join('; ');
  return `<div class="w-track${n >= 0 && n < 12 ? ' has-now' : ''}" style="--n:${n}">
    <span class="w-sr">${escapeHtml(spoken || 'Coming up')}</span>
    ${vis.map(b => `<i aria-hidden="true" class="w-b is-${b.state}" style="grid-column:${b.col + 1}/${b.colEnd + 2};--f:${Math.round(b.frac * 100)}%" title="${escapeHtml(`${periodText(b)}: ${STATE_TEXT[b.state]}`)}"${b.state === 'future' ? '' : ` data-w="panel" ${ids(r, b.pk)}`}></i>`).join('')}
  </div>`;
}

function subText(r) {
  const c = r.current, y = r.section.fourYear ? 'Every 4 years. ' : '';
  if (!c) return y + bDesc(r.benefit);
  if (c.state === 'claimed') return y + bDesc(r.benefit);
  if (c.state === 'snoozed') return `Snoozed until ${snoozeText(r)}`;
  if (c.state === 'locked') return `${r.section.unlock?.label || 'Locked'} ${Math.floor(c.end / 12) - 1}`;
  if (c.state === 'partial') return `${money(Math.round((c.amt - c.left) * 100) / 100)} of ${money(c.amt)} used. Use by ${day(c.due)}`;
  return `${y}Use by ${day(c.due)}${r.counts ? '' : '. Only counts once used'}`;
}
function snoozeText(r) {
  const [y, m] = (getSnoozedUntil(r.cardKey, r.benefit.id) || '').split('-').map(Number);
  return y ? `${MONTHS_FULL[m - 1]} ${y}` : 'later';
}

function gridRow(r, win) {
  const name = nameOf(r, Math.floor(win.to / 12));
  const shown = r.current || r.blocks.at(-1);
  const amt = r.current && r.current.state === 'partial' ? r.current.left : shown.amt;
  return `<div class="w-g w-row">
    <button type="button" class="w-name" ${act('panel', `name-${r.cardKey}-${r.benefit.id}-${shown.pk}`, ids(r, shown.pk))}>${escapeHtml(name)}<small>${escapeHtml(subText(r))}</small></button>
    ${trackHTML(r, win)}
    <div class="w-act"><span class="w-num">${r.benefit.amount === 0 && r.benefit.note ? escapeHtml(r.benefit.note) : money(amt)}</span>${claimButton(r, 'grid', name)}</div>
  </div>`;
}
function monthsHead(win) {
  return `<div class="w-g w-head" aria-hidden="true"><span></span><div class="w-months">${Array.from({ length: 12 }, (_, i) => {
    const m = MONTHS[(win.from + i) % 12];
    return `<span class="${win.from + i === NOW_ABS ? 'is-now' : ''}">${m[0]}<b>${m.slice(1)}</b></span>`;
  }).join('')}</div><span></span></div>`;
}
// Order is set by what was open when the card was opened, so a row does not
// jump away under your finger as you check things off.
const order = new Map();
function sortRows(cardKey, rows) {
  const key = `${cardKey}|${ui.offset}|${cardYear()}`;
  if (order.get('key-' + cardKey) !== key) {
    order.set('key-' + cardKey, key);
    order.set(cardKey, new Set(rows.filter(r => r.counts).map(r => r.benefit.id + r.current.pk)));
  }
  const first = order.get(cardKey);
  const rank = r => r.current && first.has(r.benefit.id + r.current.pk) ? 0 : 1;
  return rows.map((r, i) => [r, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
}

function boardHTML(keys) {
  const mode = cardYear();
  const one = windowFor(keys[0]);
  const split = ui.all && mode;                 // each card's months differ
  const label = mode ? (ui.all ? (ui.offset ? 'Previous card years' : 'Current card years') : `${mon(one.from)} to ${mon(one.to)}`) : String(CY + ui.offset);
  const body = keys.map(k => {
    const win = windowFor(k);
    const rows = sortRows(k, rowsFor(k, win));
    return (ui.all ? `<h3 class="w-sub">${escapeHtml(CARD_LABELS[k])}</h3>` : '') + (split ? monthsHead(win) : '') +
      (rows.map(r => gridRow(r, win)).join('') || '<p class="w-none">No perks to show for these months.</p>');
  }).join('');
  const seg = (on, v, t) => `<button type="button" ${act('mode', 'mode-' + v, `data-v="${v}"`)} aria-pressed="${on}">${t}</button>`;
  return `<section class="w-board" aria-label="Year grid">
    <div class="w-bar"><h2>${ui.all ? 'All cards' : escapeHtml(CARD_LABELS[keys[0]])}</h2>
      <div class="w-step"><button type="button" ${act('year', 'year-prev', 'data-v="-1"')} aria-label="Previous year"${CY + ui.offset <= firstYear() ? ' disabled' : ''}>‹</button><span aria-live="polite">${label}</span><button type="button" ${act('year', 'year-next', 'data-v="1"')} aria-label="Next year"${ui.offset >= 0 ? ' disabled' : ''}>›</button></div>
      <div class="w-seg" role="group" aria-label="Year type">${seg(!mode, 'cal', 'Calendar year')}${seg(mode, 'card', 'Card year')}</div>
      <div class="w-tools">${ui.all ? '' : `<button type="button" class="w-btn" ${act('details', 'details')}>Card details</button>`}<button type="button" class="w-btn" ${act('all', 'all')}>${ui.all ? 'Show one' : 'Show all'}</button></div>
    </div>
    ${split ? '' : monthsHead(one)}${body}
  </section>
  <div class="w-key" aria-hidden="true">${['claimed', 'partial', 'missed', 'open', 'future'].map(s => `<span><i class="w-b is-${s}" style="--f:50%"></i>${STATE_TEXT[s]}</span>`).join('')}</div>`;
}

function soonHTML(rows) {
  const list = expiringSoon(rows, SOON_DAYS, r => isSkipped(r.cardKey, r.benefit.id, r.current.pk));
  if (!list.length) return '';
  const shown = ui.soonOpen ? list : list.slice(0, SOON_SHOWN);
  const more = list.length - SOON_SHOWN;
  return `<section class="w-soon" aria-labelledby="wSoon"><h2 id="wSoon">Expiring soon</h2><div class="w-soon-list">
    ${shown.map(r => {
    const name = nameOf(r);
    return `<div class="w-soon-row"><img src="${art(r.cardKey)}" alt=""><button type="button" class="w-name" ${act('panel', `soon-${r.cardKey}-${r.benefit.id}`, ids(r, r.current.pk))}>${escapeHtml(name)}<small>${escapeHtml(CARD_LABELS[r.cardKey])}, ${r.daysLeft <= 0 ? 'last day' : plural(r.daysLeft, 'day') + ' left'}</small></button><span class="w-num">${money(r.current.left)}</span>${claimButton(r, 'soon', name)}</div>`;
  }).join('')}</div>${more > 0 ? `<button type="button" class="w-btn" ${act('soon', 'soon')} aria-expanded="${ui.soonOpen}">${ui.soonOpen ? 'Show fewer' : `Show ${more} more`}</button>` : ''}</section>`;
}

// The art is declared once, in index.html's classic card row.
function art(cardKey) {
  return document.querySelector(`.card-btn[data-card="${cardKey}"] img`)?.getAttribute('src') || 'icon-192.png';
}

function cardsHTML(keys, rowsByCard, stats) {
  return `<div class="w-cards" role="group" aria-label="Your cards">${keys.map(k => {
    const { left } = summarize(rowsByCard[k]);
    const { got, fee } = stats[k];
    const hasArt = !!document.querySelector(`.card-btn[data-card="${k}"] img`);
    return `<button type="button" class="w-card" ${act('card', 'card-' + k, `data-card="${k}"`)} aria-pressed="${!ui.all && state.activeCard === k}">
      ${hasArt ? `<img class="w-art" src="${art(k)}" alt="">` : `<span class="w-art w-art-text">${escapeHtml(CARD_LABELS[k])}</span>`}
      <span class="w-card-t"><span>${escapeHtml(CARD_LABELS[k])}</span>${left ? `<span class="w-num">${money(left)}</span>` : '<span class="w-used">All used</span>'}</span>
      <span class="w-fee"><i style="width:${fee ? Math.min(100, got / fee * 100) : 100}%"></i></span>
      <small>${got >= fee ? `${whole(fee)} fee covered, ${whole(got - fee)} ahead` : `${whole(got)} back of ${whole(fee)} fee`}</small></button>`;
  }).join('')}</div>`;
}

export function renderWallet() {
  state.selectedYear = CY;                       // calcStats and names read it
  const keys = getVisibleCardKeys();
  if (!keys.length) { set('<div class="wallet"><p class="w-none">Add a card in Settings to get started.</p></div>'); return; }
  const rowsByCard = Object.fromEntries(keys.map(k => [k, nowRows(k)]));
  const rows = keys.flatMap(k => rowsByCard[k]);
  const s = summarize(rows);
  if (!ui.picked) {                              // open on the card that needs you first
    ui.picked = true;
    state.activeCard = expiringSoon(rows, Infinity)[0]?.cardKey || keys[0];
  }
  if (!keys.includes(state.activeCard)) state.activeCard = keys[0];
  const stats = Object.fromEntries(keys.map(k => [k, { got: captured(k), fee: getFee(k, CY) }]));
  const fees = keys.reduce((t, k) => t + stats[k].fee, 0);
  const net = Math.round(keys.reduce((t, k) => t + stats[k].got, 0) - fees);

  const html = `<div class="wallet">
    <p class="w-beta">You're trying the new home screen. <button type="button" ${act('classic', 'classic')}>Back to classic</button></p>
    <div class="w-top"><div><h1>${s.left ? `${money(s.left)} waiting on ${s.cards === 1 ? 'one card' : plural(s.cards, 'card')}` : 'Every perk is used for now'}</h1>
      <p>${s.next ? `${s.next.left === s.left ? 'Expires' : `${money(s.next.left)} of it expires`} ${longDay(s.next.due)}, ${inDays(s.next.daysLeft)}` : 'New credits arrive on the 1st'}</p></div>
      <div class="w-net"><strong class="w-num">${net < 0 ? '-' : '+'}${money(Math.abs(net))}</strong><p>this card year, after ${money(fees)} in fees</p></div></div>
    ${soonHTML(rows)}
    ${cardsHTML(keys, rowsByCard, stats)}
    ${boardHTML(ui.all ? keys : [state.activeCard])}
  </div>`;
  paint(html);
  refreshPanel();
}

// First paint fades in like every other view. Redraws swap in place: a fade on
// every claim would flash the page and lose the card row's scroll position.
function paint(html) {
  const main = document.getElementById('main');
  const old = main.querySelector('.wallet');
  if (!old || main.classList.contains('transitioning')) {
    set(html, () => document.querySelector('.w-card[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    return;
  }
  const k = main.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  const x = old.querySelector('.w-cards')?.scrollLeft || 0;
  main.innerHTML = html;
  const row = main.querySelector('.w-cards');
  if (row) row.scrollLeft = x;
  if (k) main.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}

// ── Perk panel ─────────────────────────────────────────────────────────────
// Lives outside #main so a background sync redrawing the page leaves it open.
const panelEl = () => document.getElementById('walletPanel');
export const walletPanelOpen = () => !!panelEl()?.classList.contains('open');

export function closeWalletPanel() {
  if (!walletPanelOpen()) return;
  panelEl().classList.remove('open');
  document.getElementById('walletPanelOverlay').classList.remove('open');
  const k = ui.opener;
  ui.panel = ui.opener = null;
  if (k) document.querySelector(`#main [data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}
function openPanel(cardKey, id, pk, opener) {
  ui.panel = { cardKey, id, pk };
  ui.opener = opener;
  refreshPanel(true);
  panelEl().classList.add('open');
  document.getElementById('walletPanelOverlay').classList.add('open');
  panelEl().querySelector('.w-p-close').focus({ preventScroll: true });
}

// A year back through the window on screen, so December can still be marked in
// January. Periods that have not started are left out.
function panelBlocks({ cardKey, id }) {
  const win = windowFor(cardKey);
  const span = { from: Math.min(win.from, NOW_ABS - 12), to: Math.max(NOW_ABS, Math.min(win.to, NOW_ABS + 11)) };
  const found = rowsFor(cardKey, span).filter(r => r.benefit.id === id);
  return { row: found[0], blocks: found.flatMap(r => r.blocks).filter(b => b.state !== 'future').reverse() };
}

function refreshPanel(force) {
  const p = ui.panel;
  if (!p) return;
  const el = panelEl();
  // Never redraw under someone typing an amount.
  if (!force && document.activeElement?.id === 'wPartial') return;
  const { row, blocks } = panelBlocks(p);
  const b = blocks.find(x => x.pk === p.pk);
  if (!row || !b) { closeWalletPanel(); return; }
  const ben = row.benefit, used = b.state === 'claimed';
  const name = bName(p.cardKey, ben, Math.floor(b.end / 12));
  const note = getNote(p.cardKey, p.id, p.pk);
  const part = getPartialUsed(p.cardKey, p.id, p.pk);
  const streak = row.section.cadence === 'monthly' ? getStreak(p.cardKey, p.id) : 0;
  const unlockedAt = ben.unlock ? getUnlockedAt(p.cardKey, ben.unlock, p.pk) : null;
  const usable = b.state !== 'locked';
  const k = el.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  el.innerHTML = `<div class="w-p-head"><div><h2 id="wPanelTitle">${escapeHtml(name)}</h2><p>${escapeHtml(CARD_LABELS[p.cardKey])}, ${money(b.amt)}</p></div><button type="button" class="w-p-close" ${act('close', 'p-close')} aria-label="Close">✕</button></div>
    <p class="w-p-desc">${escapeHtml(bDesc(ben, Math.floor(b.end / 12)))}</p>
    <label class="w-p-field" for="wPeriod">Period<select id="wPeriod" data-k="p-period">${blocks.map(x => `<option value="${x.pk}"${x.pk === p.pk ? ' selected' : ''}>${escapeHtml(`${periodText(x)}: ${STATE_TEXT[x.state]}`)}</option>`).join('')}</select></label>
    ${ben.unlock ? `<div class="w-p-row"><span>${unlockedAt ? `Unlocked${typeof unlockedAt === 'string' ? ' ' + escapeHtml(unlockedAt) : ''}` : escapeHtml(subText({ ...row, current: { ...b, state: 'locked' } }))}</span><button type="button" class="w-btn" ${act('unlock', 'p-unlock')}>${unlockedAt ? 'Undo' : 'Mark unlocked'}</button></div>` : ''}
    ${usable && ben.partial ? `<label class="w-p-field" for="wPartial">Amount used<span class="w-p-amt">$<input id="wPartial" data-k="p-partial" type="number" inputmode="decimal" min="0" max="${b.amt}" step="0.01" value="${used ? b.amt : part || ''}" placeholder="0"> of ${money(b.amt)}</span></label>` : ''}
    ${usable ? `<button type="button" class="w-p-main${used ? ' is-on' : ''}" ${act('p-claim', 'p-claim')} aria-pressed="${used}">${used ? `${TICK} Claimed. Tap to undo` : ben.partial ? 'Claim the full amount' : 'Claim'}</button>` : ''}
    ${used ? `<div class="w-p-row"><span>${isCredited(p.cardKey, p.id, p.pk) ? 'Credit posted to your statement' : 'Waiting for the credit to post'}</span><button type="button" class="w-btn" ${act('credit', 'p-credit')}>${isCredited(p.cardKey, p.id, p.pk) ? 'Undo' : 'Mark posted'}</button></div>` : ''}
    <div class="w-p-row"><span class="w-p-note">${note ? escapeHtml(note) : 'No note for this period'}</span><button type="button" class="w-btn" ${act('note', 'p-note')}>${note ? 'Edit note' : 'Add note'}</button></div>
    ${streak >= 2 ? `<div class="w-p-row"><span>${streak} months in a row</span></div>` : ''}
    <div class="w-p-row"><span>${isGloballySnoozed(p.cardKey, p.id) ? `Snoozed until ${snoozeText(row)}` : 'Leave this perk out of all totals for a while'}</span><button type="button" class="w-btn" ${act('snooze', 'p-snooze')}>${isGloballySnoozed(p.cardKey, p.id) ? 'Resume' : 'Snooze'}</button></div>`;
  if (k) el.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
}

// ── Actions ────────────────────────────────────────────────────────────────
function claim(cardKey, id, pk) {
  const ben = CARDS[cardKey].sections.flatMap(s => s.benefits).find(b => b.id === id);
  const was = isUsed(cardKey, id, pk);
  if (ben.partial) setPartialUsed(cardKey, id, pk, was ? 0 : getBenefitTotal(cardKey, id));
  else toggle(cardKey, id, pk);
  haptic('light');
  if (!was) checkAllClaimed(cardKey);
  renderWallet();
}

export function pickWalletCard(cardKey) {
  state.activeCard = cardKey; ui.picked = true; ui.all = false; ui.offset = 0;
}

/** `app` carries the pieces main.js owns: modals, the card sheet and the switch. */
export function initWallet(app) {
  const onClick = e => {
    const t = e.target.closest('[data-w]');
    if (!t) return;
    const d = t.dataset, p = ui.panel;
    switch (d.w) {
      case 'claim': claim(d.card, d.id, d.pk); break;
      case 'panel': openPanel(d.card, d.id, d.pk, d.k || t.closest('.w-row')?.querySelector('.w-name')?.dataset.k); break;
      case 'card': pickWalletCard(d.card); haptic('light'); renderWallet(); break;
      case 'all': ui.all = !ui.all; renderWallet(); break;
      case 'soon': ui.soonOpen = !ui.soonOpen; renderWallet(); break;
      case 'year': ui.offset = Math.min(0, ui.offset + Number(d.v)); renderWallet(); break;
      case 'mode':
        try { d.v === 'card' ? localStorage.setItem(MODE_KEY, 'card') : localStorage.removeItem(MODE_KEY); } catch (err) {}
        renderWallet(); break;
      case 'details': app.openCardSheet(state.activeCard); break;
      case 'classic': app.setDesign(false); break;
      case 'close': closeWalletPanel(); break;
      case 'p-claim': claim(p.cardKey, p.id, p.pk); break;
      case 'credit': toggleCredited(p.cardKey, p.id, p.pk); renderWallet(); break;
      case 'unlock': {
        const u = CARDS[p.cardKey].sections.flatMap(s => s.benefits).find(b => b.id === p.id).unlock;
        setUnlocked(p.cardKey, u, p.pk, !isUnlocked(p.cardKey, u, p.pk)); renderWallet(); break;
      }
      case 'note': case 'snooze': {
        const { row, blocks } = panelBlocks(p);
        const name = bName(p.cardKey, row.benefit);
        if (d.w === 'note') app.openNoteModal(p.cardKey, p.id, p.pk, name, periodText(blocks.find(b => b.pk === p.pk)));
        else if (isGloballySnoozed(p.cardKey, p.id)) { setSnoozedBenefit(p.cardKey, p.id, null, null); renderWallet(); }
        else app.openSnoozeModal(p.cardKey, p.id, name);
      }
    }
  };
  document.getElementById('main').addEventListener('click', onClick);
  const el = panelEl();
  el.addEventListener('click', onClick);
  document.getElementById('walletPanelOverlay').addEventListener('click', closeWalletPanel);
  el.addEventListener('change', e => {
    if (e.target.id === 'wPeriod') { ui.panel.pk = e.target.value; refreshPanel(); }
    if (e.target.id === 'wPartial') {
      const { blocks } = panelBlocks(ui.panel);
      const max = blocks.find(b => b.pk === ui.panel.pk).amt;
      const amt = Math.min(max, Math.max(0, parseFloat(e.target.value) || 0));
      e.target.value = amt || '';
      setPartialUsed(ui.panel.cardKey, ui.panel.id, ui.panel.pk, amt);
      renderWallet();
      setTimeout(() => refreshPanel(), 0);        // once focus has moved on
    }
  });
  // Keep Tab inside the panel while it is open.
  el.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const f = [...el.querySelectorAll('button,select,input')];
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
  });
}
