# Wallet home screen (beta)

Date: 2026-12-27. Status: approved 2026-12-27 (DEV-205).

## Intent

Make Perks Ledger look and feel modern without losing the current app. The new
home screen ("Wallet") is an opt-in beta. Classic stays the default, and
switching between them is one tap and never affects saved data.

**Goals**
- See what is left, what expires soon and how each card's year is going, on one screen.
- Claim a perk in one tap. Reach notes, snooze and partial amounts in two.
- Readable type: nothing under 13px on the new screen (classic uses a lot of 9-11px).
- Both themes, phone and desktop.

**Not in this beta**
- Restyling Money, Alerts, Achievements, Settings or any other page.
- Changing the sidebar, header or bottom tab bar, beyond the switch-back link.
- New tables, synced fields or changes to the saved data format.

**It has failed if** a claim made in one design is missing or different in the
other, or if someone in the beta cannot find their way back to classic.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Switch inside the app (chosen)** | Same login, same data, instant to go back. Two home screens to maintain until one is retired. |
| Separate preview site | Classic code untouched, but a second address, a second install on the phone, and it drifts from the live app. |
| Replace classic, revert with git if disliked | Least code, but going back needs a deploy and affects every user. |

The owner chose the layout from four clickable mockups: the card row from
option B plus the year grid from option C.

## The switch

- Settings gets an "Appearance" section with "Try the new design (beta)", off by default.
- The same Settings switch goes back to classic. (Wallet first had a "Back to classic"
  link at the top; the owner asked for it to be removed on 2026-12-27.)
- Stored in `localStorage` as `perks-design` = `wallet` or absent, the same way
  `perks-theme` works. It is per device and must not be added to
  `PAYLOAD_EXTRAS`, which would sync it.
- Added 2026-12-27 at the owner's request: the switch also themes every other page
  (colours, Figtree, corner sizes). Their layouts are unchanged.
- Turning it on opens Wallet. Turning it off opens classic All Cards.

## Screen, top to bottom

1. **Headline.** "$X waiting on N cards", with what expires next underneath. Net
   position against annual fees on the right.
2. **Expiring soon.** Open perks across all cards that end within 14 days,
   soonest first, then largest. Shows three, with "Show N more" expanding in
   place. Each has a Claim button. Hidden when empty. Dismissed (skipped) perks
   are left out.
3. **Cards.** Art, name, amount left (or "All used"), fee progress bar and a line
   such as "$795 fee covered, $295 ahead". Four across on desktop, a sideways
   swipe on phones. Follows the saved card order. Tapping a card selects it.
4. **Year grid** for the selected card, open perks first. One row per perk: name,
   deadline, 12-month track, amount, Claim. Controls: `‹ 2026 ›`, Calendar year /
   Card year, Show all / Show one, and Card details.
5. **Legend.**

**Block states:** claimed, partly used (filled in proportion), missed, open now,
coming up, locked (the $75K unlock) and snoozed. State is never shown by colour
alone: each block has a text label for screen readers, and the panel spells it out.

**Year switch.** Calendar year (default) is January to December. Card year is the
12 months from the card's anniversary. In "Show all" with Card year selected,
each card gets its own month header because the months differ. The choice is
remembered per device.

**Perk panel.** Tapping a perk's name or one of its blocks opens a panel: a bottom
sheet on phones, a side panel on desktop. It has a period picker, claimed on/off,
amount used (partial perks), note, credit posted, streak, snooze or resume, and
"Mark unlocked" where it applies. The period picker keeps backfilling possible,
such as marking a December perk on January 1.

**Card details** opens the existing card sheet (fee, earning rates). It replaces
the flip, because tapping a card now selects it. The fee-date editor is linked
from there. Drag to reorder stays in classic during the beta.

**Look.** Figtree. Cool blue-gray page, white panels, navy ink, gold for claimed.
Dark theme: navy page and panels, the same gold. Text must meet 4.5:1 contrast in
both themes. Respect `prefers-reduced-motion`.

## The numbers

**The net figure will differ from classic home.** Classic's "Claimed / Fee
coverage / In profit" (`buildAllCardsSummary`) adds up only the *current* month,
quarter, half and year, then compares that with full annual fees. Earlier months
are not counted, and it drops sharply every January 1.

Wallet uses value captured so far in each card's year against that card's fee:
`calcStats(cardKey, c => getCardYearPeriods(cardKey, c), isPCurrent).captured` and
`getFee(cardKey, CY)`. Portfolio Value uses the same basis, before it adds points
redeemed. The label reads "this card year". Classic's number is not changed here.

**Amount left** is the unused remainder, so $40 used of a $100 credit leaves $60.
Classic's "Total available" counts the full $100, so these can differ too.

Snoozed, expired, not-yet-started and still-locked perks count toward nothing, as today.

## How it is built

- **`js/wallet-model.js`**: pure, no DOM or storage, like `breakeven-model.js`.
  Turns a card, a 12-month window and lookup functions into rows and blocks, and
  builds the Expiring soon list. Tested directly.
- **`js/wallet-view.js`**: `renderWallet()` and the perk panel.
- **`css/wallet.css`**: every rule scoped under `.wallet`, so classic cannot change.
  Linked from `index.html` with `?v=` so `bump-version.sh` keeps it fresh.
- **No new save code.** Claims, partials, notes, credits, snoozes and unlocks all go
  through the existing `storage.js` functions.

**Navigation.** With the beta on, `setActiveView()` sends `all-cards`,
`this-period`, `card-year` and `ytd` to `wallet`. That one point covers the Home
button, `#card=` links from Nexus, number keys and `goToCardPeriod()`. Startup
calls `render()` directly, so it needs the same rule. The old card row, four tabs
and year buttons are hidden; swiping between those four views is off.

### Traps found in the current code

1. **Period keys.** `getYTDPeriods()` gives anniversary-based perks a calendar key
   (`2026-annual`), but claims are saved under a card-year key
   (`cy-2026-4-annual`). The grid must build blocks from the saved keys and clip
   them to the visible months, or claimed perks will look missed. One calendar
   year can include parts of two card years.
2. **Direct calls to `renderCurrent()`.** Saving or clearing a note, and the shared
   `.check-btn` handler, call it directly and would draw classic over Wallet. The
   note handlers must call `render()`. Wallet uses its own button class.
3. **`state.activeCard`.** The shared claim handler assumes the active card. Wallet
   buttons carry their own card key, because Expiring soon and Show all mix cards.
4. **Undo on partial perks (existing bug).** Undo clears the "used" flag but leaves
   the dollar amount, so the money still counts. Undo must restore the previous
   amount. This fixes classic too.
5. **Four-year perks** (Global Entry) keep a yearly key. Label them "every 4 years"
   and do not show other years as missed.

## Testing

- **Model:** every cadence in both year modes; a card with a mid-year anniversary;
  the Feb-Jan credit; perks that start or end mid-year; partial, snoozed, locked
  and four-year perks; December 31 and January 1; Expiring soon order and cutoff.
- **Wiring:** switch off means classic is unchanged; all four old destinations and
  `#card=` reach Wallet when on; `perks-design` never enters the sync payload.
- **Undo:** a partial perk returns to its earlier amount.
- All 165 existing tests still pass.
- **By hand:** both themes at 390px and desktop width; keyboard only; claim in
  Wallet then check classic, and the reverse. Use a test account, not live data.

## Rollout

1. Log the DEV ticket.
2. Build on a branch and open a pull request that says `Closes DEV-x`.
3. Owner tries the preview, then merges. Classic remains the default for everyone.
4. Review around January 31, 2027, after one month of resets: make Wallet the
   default and restyle the other pages, keep adjusting, or remove it.

Removing it means deleting three files, the switch and the routing rule. No saved
data needs converting.

## Calls made while writing this

These were not discussed; change any of them.
- The sidebar and bottom tab bar stay as they are, so every page stays reachable.
  The mockup's small top menu is not part of the beta.
- "Expiring soon" means 14 days.
- Calendar year is the default.
- Card flip becomes a "Card details" button, and reordering stays in classic.
- The net figure uses the card year.
