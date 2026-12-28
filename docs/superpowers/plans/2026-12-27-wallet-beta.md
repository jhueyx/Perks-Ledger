# Wallet home screen (beta): implementation plan

**Ticket:** DEV-205. **Spec:** `docs/superpowers/specs/2026-12-27-wallet-beta-design.md`.
Built inline on `feature/dev-205-wallet-beta`.

**Constraints:** no build step, no new dependencies, no change to saved data.
`perks-design` never enters the sync payload. Classic output is unchanged when the switch is off.

- [x] **1. Model** `js/wallet-model.js`, `tests/wallet-model.test.mjs`. Pure. Produces
  `periodsBetween(cadence, from, to, fee)`, `buildRow(...)`, `expiringSoon(rows, days)`, `summarize(rows)`.
  Period keys must equal those from `getCardYearPeriods()` for every cadence.
- [x] **2. Undo fix** `js/storage.js`, `js/main.js`. `perks:benefit-toggled` carries `prevPartial`; undo restores it.
- [x] **3. Switch and routing** `js/design.js`, `js/main.js`, `js/views.js`, `index.html`.
  `walletOn()`, `setWalletOn(on)`, `resolveHome(primary)`. Settings > Appearance.
- [x] **4. View** `js/wallet-view.js`, `css/wallet.css`. `renderWallet()`, perk panel.
- [x] **5. Check by hand** signed out of live data: both themes, phone and desktop, keyboard, claim in one design and read in the other.

## Review focus

1. January 1: December can still be marked, and new periods are open.
2. Between the 1st of the fee month and the fee day, card-year perks belong to the ending year.
3. A $75K credit unlocked in November is usable before its calendar year starts.
4. Months before a card was opened are not shown as missed.
5. Typing a partial amount while a background sync redraws the page.
