// Which design this device shows: classic (default) or the Wallet beta, which
// has its own home screen and themes every other page.
//
// Stored per device, like perks-theme. Keep it out of PAYLOAD_EXTRAS in
// storage.js: syncing it would switch every device at once.
export const DESIGN_KEY = 'perks-design';
export const HOME_VIEWS = ['all-cards', 'this-period', 'card-year', 'ytd'];

export function walletOn() {
  try { return localStorage.getItem(DESIGN_KEY) === 'wallet'; } catch (e) { return false; }
}
export function setWalletOn(on) {
  try { on ? localStorage.setItem(DESIGN_KEY, 'wallet') : localStorage.removeItem(DESIGN_KEY); } catch (e) {}
}

/** Send any home destination to whichever home screen is switched on. */
export function resolveHome(primary) {
  if (walletOn()) return HOME_VIEWS.includes(primary) ? 'wallet' : primary;
  return primary === 'wallet' ? 'all-cards' : primary;
}

/** Mark the design (themes every page) and whether the Wallet home is showing. */
export function applyScreen(view) {
  const root = document.documentElement;
  const on = walletOn();
  if (on) root.setAttribute('data-design', 'wallet'); else root.removeAttribute('data-design');
  if (view === 'wallet') root.setAttribute('data-screen', 'wallet'); else root.removeAttribute('data-screen');
  const dark = root.getAttribute('data-theme') === 'dark';
  document.getElementById('themeColorMeta')?.setAttribute('content',
    on ? (dark ? '#0C1220' : '#E6EBF1') : (dark ? '#111210' : '#F5F3EF'));
}
