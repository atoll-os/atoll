# Plan: the collapsible quick-settings shade

Issue: [#115](https://github.com/atoll-os/atoll/issues/115). Related: #146 (Hotspot tile), #55 (audio
output chooser), #106 (speaker toggle in calls), #145 (power key with the shade down).

This is a plan. Nothing in it is built or measured yet. Every number that depends on the theme or on
the 6T is marked as something a test or the phone check has to confirm, and every animation value is
a named proposal.

Revised on 2026-12-18 after the owner's decisions in #115: editing happens in the shade (an edit
mode with animated drag and drop), the work is a part of `shell@atoll` where an extension can reach,
and Priel's behaviour vocabulary may be shared. Decisions 1 and 5, the phases and the risks changed;
the Settings panel and the D-Bus interface are gone.

Revised on 2026-12-22 after the owner used the shade: the two states were two layouts with a fade
between them, and now one layout changes its shape under the finger. Decision 7 is new and says what
it replaces in decisions 2 to 4. The phases below stand as they were planned, stand-ins included.

## What the code looks like today

Read at `atoll-os/gnome-shell-mobile`, branch `atoll-51`:

- `js/ui/quickSettings.js`, `QuickSettingsMenu`: one sheet (`this.box`) holding `_innerBox`, a vertical
  box of three children: `_panelBox` (clones of the top bar, phone only), `_grid` (every item, laid
  out by `QuickSettingsLayout`, two columns, four in landscape) and `_messageList` (a
  `Calendar.CalendarMessageList`, the notifications).
- Two pan gestures move the sheet. The top bar's (`panel.js`, `_panGesture`) calls
  `menu.panelPanBegin/Update/End`, looked up on the menu at each call, and slides the sheet in by
  `box.translation_y`. The sheet's own (`menu._panGesture` on `_boxPointer`) slides it out again
  when pushed up; its four handlers are bound at construction.
- The notification list scrolls through its own pan gesture, which steps aside (`_panMayRecognize`
  returns false) when the list is at its top and the finger moves down, or at its bottom and the
  finger moves up. The lock screen's swipe up depends on that. The gesture is a local variable in
  the list's constructor (`calendar.js`), not a field.
- The shade tells phone from desktop by `Main.layoutManager.size_class === SizeClass.XSMALL` and by
  the `#uiGroup.xsmall` style class.
- Items have no identity. `panel.js` inserts the built-in ones in a fixed order; an extension adds
  its own through `addExternalIndicator()`, which places them before the background-apps item.
- `QuickSettingsMenu` is exported; `QuickSettingsLayout` and its child meta are not, but both are
  reachable from the live grid (`menu._grid.layout_manager`).
- The `unlock-dialog` session mode has `quickSettings` in its panel, so the shade opens over the lock
  screen.
- The app grid starts a drag after a hold (`DND.makeDraggable(this, {timeoutThreshold: 200})`), and
  `dnd.js` snaps a cancelled drag back in 250 ms.

Atoll's side: `atoll/shell-atoll/` adds tiles through `addExternalIndicator()`
(`stayawaketoggle.js`, `flashlighttoggle.js`), has its settings in
`atoll/schemas/org.gnome.shell.extensions.atoll.gschema.xml`, and runs in the `user` and
`unlock-dialog` session modes. `atoll/tests/quicksettings-pull.sh` pulls the shade down with a
virtual touchscreen at 360x780; `.github/workflows/mobile-shell.yml` runs it against the built
shell. The extension also runs on Debian's gnome-shell in CI.

## Decisions

### 1. Where it lives

**Everything is a part of `shell@atoll`. This plan adds no patch to gnome-shell-mobile.** The first
version of this plan put the behaviour into the fork, because the states and gestures are private
parts of `QuickSettingsMenu`. Reading the code again for the owner's wish (extension where
possible) shows that an extension reaches every piece:

| Piece | How the extension reaches it |
| --- | --- |
| Tile ids, order, hiding | Watch `child-added` on `menu._grid`, reorder its children, guard their visibility. Works with the shell's own layout, on any shell. |
| The top bar's pull ending at collapsed | Nothing to change. `panelPanBegin/Update/End` slide by the sheet's height; when the sheet is collapsed before it lays out, that height is the collapsed one. |
| The sheet's pull between collapsed and expanded | Take over `menu._panGesture`: block the shell's four handlers and connect the extension's, or (fallback) disable it and add an own `Clutter.PanGesture` to `_boxPointer`. |
| Collapsed row, handle, pages, dots | Own actors added to `_innerBox`, and an own layout manager set on `menu._grid` that honours the shell's contract (the `column-span` child property, the overlay placeholder). |
| The list stepping aside while expanded | Find the list's pan gesture through `get_actions()` and disable it while the shade is expanded. |
| Edit mode | Own actors and gestures only. |

What decides it: the extension is where Atoll's phone behaviour already lives, a phase ships
without moving `SHELL_COMMIT`, and the edit mode (the largest part now) would be an extension part
in any split. The cost is that the extension leans on private fields. Three things contain that:

- **One shape check at `enable()`.** It looks for every private field the shade parts use
  (`_grid`, `_innerBox`, `_boxPointer`, `_messageList`, `_panGesture`, the overlay placeholder at
  `_grid.layout_manager._overlay`, the list's pan gesture at `_messageList._scrollView`, the
  layout's properties). If one is missing, the collapse, the pages and the edit mode stay off, the
  shade is the shell's own, and the log names the missing field. Order and hiding need only `_grid`
  and stay on. (The pattern is Quick Settings Notifications' `ShellShapeError`.)
- **Atoll's tests run against the built fork** in `mobile-shell.yml`, so a rebase that breaks a
  private field fails CI at the pull request that moves `SHELL_COMMIT`. One test asserts that the
  shape check passes on the fork: failing closed must not pass for green.
- **Everything is undone in `disable()`**: handlers unblocked, the shell's layout manager back,
  children in the shell's order, visibility as the system last set it.

**Seams, if a spike shows the reach is unreliable.** Two one-line fork patches without behaviour
are the fallback, each with a row in `PATCHES.md`: `CalendarMessageList` keeps its pan gesture in a
field, and `quickSettings.js` exports `QuickSettingsLayout`. Neither is planned; the extension must
not depend on them silently (the shape check accepts either form).

**Debian's gnome-shell in CI** has no notification list in the shade and no `xsmall` size class, so
only order and hiding apply there, and their test runs on both shells.

**The settings are two keys in the extension's schema** `org.gnome.shell.extensions.atoll`, because
the code that reads and writes them is the extension, and the schema must exist wherever the
extension runs:

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `quick-settings-tile-order` | `as` | Atoll's default order (phase 1) | Tile ids in the order they show. |
| `quick-settings-hidden-tiles` | `as` | `[]` | Tile ids that do not show. |

The default order is the schema's default, so no override file is needed and "Reset" is
`g_settings_reset` on both keys.

**Tiles get an id.** Atoll's own tiles set `item.tileId` (`atoll.stay-awake`, `atoll.flashlight`,
`atoll.hotspot`, `atoll.location`). For the shell's built-in toggles the extension holds a table from GObject type
name to id (`wifi`, `bluetooth`, `auto-rotate`, …; the full list goes into the key's description).
A tile in neither falls back to its type name. The tiles test asserts on the built fork that every
built-in toggle resolves through the table, so a class renamed at a rebase fails CI instead of
moving a tile to the end.

**What counts as a tile.** The toggles: items of column span 1. The system row, the sliders and the
background-apps item are not tiles; they keep their fixed places and the keys do not name them.

**How the extension resolves the keys.** The shown order is: the ids of the order key that exist
now, in that order; then every existing tile the key does not name, in the order the shell inserted
it; minus the hidden ones. Only the edit mode writes the keys. An id that names no tile now (an
extension that is off) stays in the key, after the same predecessor, and takes its place again when
the tile returns.

**Hiding does not fight the system.** The shell shows and hides tiles itself (no Bluetooth adapter).
The extension records what the system last asked for each tile and shows a tile only when the
system wants it shown and the key does not hide it. A plain `hide()` would be undone by the next
property binding; a `show`-to-`hide` guard alone would lose the system's wish.

**Licences: ideas, not code.** `atoll/debian/copyright` puts `shell-atoll/` under Expat, apart
from the files copied from VibeOS (GPL-2.0-or-later). Quick Settings Tweaks and Sanket are GPL-3.0,
Quick Settings Scroll is GPL-2.0-or-later, Quick Settings Notifications GPL-2.0. The shade modules
are written new and stay Expat; nothing is copied or translated from those extensions. What the
plan takes as ideas: the `child-added` watch and the match by type name (Quick Settings Tweaks),
an `as` order key and neighbours that slide during a drag (Sanket, the closest precedent for the
edit mode; read it for behaviour before phase 4), the shape check (Quick Settings Notifications),
and that a tile's menu overlay follows the grid through its constraints when the grid is wrapped
(Quick Settings Scroll).

**The keys apply in every size class**, the collapse, the pages and the edit mode only on the
phone. A desktop running the extension follows the keys but has no editor in this plan.

### 2. The collapsed row

- **One row of icon-only buttons, the first tiles of the shown order.** No second list and no
  separate key: what is first in the edit mode is what the collapsed row shows. A tile the system
  hides (no Bluetooth adapter) gives its place to the next one.
- **The count follows the width**, clamped to 4 to 8:
  `floor((row width + minimum spacing) / (button size + minimum spacing))`, with the button as high
  as a toggle is today (`$scalable_icon_size * 3`) and the spacing `$base_padding`. The row then
  spreads the buttons evenly. At the 6T's logical width of 360 this should give six in portrait; the
  test asserts the formula against the allocated sizes, and the phone check confirms the number. A
  fixed count would either waste the landscape width or crowd a narrower phone.
- **Icon only**, round, in the toggle's own colours: accent when on, the neutral fill when off. The
  title is the accessible name. A subtitle (the Wi-Fi network's name) shows only expanded.
- **The buttons are the tiles themselves**, given a square of their height by the grid's layout
  manager (decision 7; until 2026-12-22 they were stand-ins bound to the tiles). They stay children
  of the grid, so an extension's tile and its signal handlers are never reparented.
- **A tap does what a tap on the tile's label half does expanded.** For Wi-Fi, Bluetooth and Hotspot
  that is on and off. The same icon never does two things depending on the state of the shade.
- **A long press opens the tile's page in Settings**, collapsed and expanded, on its arrow, too, and closes the shade (since
  2026-12-30, the owner's wish; until then it opened the tile's menu, and only collapsed). The page is the tile's own entry
  for Settings where its menu shows one, else `tilesettings.js`'s table by tile id. It is a long-press gesture of the
  extension's: the existing `popup-menu` signal does not fire under touch. The menu stays behind the arrow of the expanded
  tile, which a screen reader and a keyboard reach as before.
- **Without a page nothing changes**: the flashlight, and every tile on the lock screen, where Settings never opens. A long
  press on a collapsed button expands the shade and opens the tile's menu; on an expanded tile it is a tap.
- **A menu never opens over the collapsed row.** That long press, or any tile that opens its menu by itself, expands the shade
  first and opens the menu there. The menu's overlay is placed relative to the grid, so this is also the only place
  it can sit correctly. The extension connects to each tile menu's `open-state-changed`, which
  covers every tile, Hotspot included.
- **The sliders and the system row show only expanded.** The volume has its keys; brightness and
  the power buttons are one pull away. This is what gives the notifications the room.

How the related issues fit:

- #146 Hotspot: a `QuickMenuToggle` in `shell@atoll` with `tileId` `atoll.hotspot`. Collapsed, a tap
  turns it on or off (or opens Settings when no hotspot is set up, as the issue says); a long press
  opens Settings' Wi-Fi page, and its menu is behind the arrow of the expanded tile. The default order decides whether it is in the first row.
- #55 audio output chooser: it belongs to the volume slider's menu in the expanded shade, not to a
  tile, so it takes no tile room and does not show collapsed. If the owner later wants it one tap
  away, it becomes a tile with a menu and follows the rules above without further work.
- #106 speaker toggle: it stays on Calls' call screen. The shade carries no call route.

### 3. The gestures

Three states: closed, collapsed, expanded. **One gesture moves one stage.**

| Gesture | From | To |
| --- | --- | --- |
| Pull down from the top bar | closed | collapsed |
| Pull down on the shade | collapsed | expanded |
| Push up on the shade | expanded | collapsed |
| Push up on the shade | collapsed | closed |
| Tap on the handle | collapsed / expanded | the other |
| Tap outside, Escape | any | closed |

- **The shade always opens collapsed**, however it was left and however it is opened (pull, tap on
  the status icons, the keyboard shortcut). Closing resets the state.
- **The pull from the top bar ends at collapsed, however long it is.** The sheet's height depends on
  how many notifications there are, so "pulled further" has no place on the screen that stays the
  same from one pull to the next; and a long pull out of habit must not defeat the default. The code
  already clamps the overshoot (`translation_y > 0`), so `panelPanBegin/Update/End` stay as they
  are: the height they slide by is the collapsed sheet's.
- **The second pull expands.** The extension's handlers on the sheet's pan gesture take a direction
  at the start. Down while collapsed drives an `expansion` value from 0 to 1, one to one with the
  finger over the difference between the two heights; up while expanded drives it back; up while
  collapsed is today's closing, with the shell's own numbers. On release, position and velocity pick
  the nearer stage of the two, with the thresholds the closing already uses (three quarters of the
  way, or a flick). A flick does not skip a stage.
- **A handle sits under the tiles**, a short pill as on Adwaita's sheets. It shows that the tiles
  pull out, and a tap or Enter on it toggles the state, so nothing depends on a gesture alone (HIG:
  every gesture has another way).
- **The notification list.** The list keeps scrolling by its own gesture and keeps stepping aside at
  its ends. That gives, without new code: a pull down on a list at its top expands the tiles; a push
  up on a list at its bottom, or on one too short to scroll, collapses or closes. One new rule: while
  the shade is expanded, a push up that begins on the list collapses the tiles first instead of
  scrolling. Expanded, the list has little or no height, and the finger pushing the notifications up
  is asking for them. The extension disables the list's pan gesture while `expansion` is 1.
- **The scroll position does not drive the collapse.** The list's height changes while the tiles
  collapse, so a collapse tied to the scroll position would move the content under the finger that
  is scrolling it. The gesture rule above gives the same result without that loop.
- **The lock screen.** The shade works over the lock screen with the same three states and the same
  order and visibility. What a tile may do while locked stays each indicator's own decision, as
  today. The edit button does not show while locked. The lock screen's swipe up keeps working,
  because the list's stepping aside at its ends is unchanged; `lockscreen-swipe.sh` guards it.
- **The power key (#145).** Neither state adds a grab or changes the sheet's modality; the pan
  gestures only move actors. The gate presses the power key with the shade collapsed and expanded.
- **Without animations** (`St.Settings.enable_animations` off) the states switch at once, also under
  the finger: nothing is shown half way, and the state changes where a release would settle on it.

### 4. The expanded grid

Top to bottom: the top bar's row, the system row, the sliders, the tiles, the row with the page dots
and the edit button, the background-apps item, the handle, the notifications.

- **Pages, sideways, not scrolling.** Every vertical movement on the shade already has a meaning
  (expand, collapse, close, scroll the notifications). A vertically scrolling grid would add a
  fourth and make the others depend on where the grid's scroll stands. The horizontal axis is free
  in the tile area, and GNOME's app grid is the precedent for pages with dots.
- **A page holds up to four rows in portrait (eight tiles) and two in landscape (eight tiles)**,
  fewer where the screen is too short for the sliders and the rows together. The pager keeps the
  height of a full page on its last page, so nothing below it moves when the page changes.
- **The dots are `PageIndicators`** (`js/ui/pageIndicators.js`), reactive: a tap goes to that page.
  With one page they do not show. Keyboard focus moving onto a tile brings its page into view.
- **The edit button sits at the trailing end of the dots' row**: a flat round button with
  `document-edit-symbolic`, accessible name "Edit Quick Settings". It is under the thing it edits,
  where Android has it, and in a row the extension owns, so it reaches into no shell widget. The row
  shows whenever the shade is expanded, also with one page.
- **The page gesture is a `Clutter.PanGesture` on the X axis**, like every other gesture in the
  shade; the axis keeps it apart from the vertical ones. The shade opens on the first page.
- **One layout manager owns the slots.** The extension's layout manager on `menu._grid` places the
  tiles by slot (page, row, column), reports the tile area's height from `expansion`, and keeps the
  shell's contract: it reads each child's `column-span` from the shell's meta before it takes over
  and offers the same child property afterwards, and it places the overlay placeholder under the row
  of the open menu. Children also stay in the resolved order, so focus order follows.
- **The look** uses what the theme has: `.quick-toggle` for the tiles and the collapsed buttons, the
  page indicator's style for the dots, the sheet's own background. No new colour, no new shape
  beyond the handle. Between the states the tiles change their shape (decision 7).
- **A tile's menu on a later page** opens over the grid as on the first; the overlay's placeholder
  stays the grid's child. The pages test covers it.

### 5. Editing: the edit mode

**Editing happens in the shade, by touch.** The owner decided this on 2026-12-18, replacing the
Settings panel of the first plan. There is no Settings panel and no D-Bus interface: the editor
runs in the shell and sees the tiles itself. GNOME Settings gets no patch from this plan; a link
from Settings into the edit mode can follow if the owner misses one.

**Entry and exit.**

- The edit button (decision 4) enters. So the way in is: pull, pull, tap.
- The sheet grows to the full height and shows three things: a header with the title "Edit Quick
  Settings" and a "Done" button (suggested style) at its trailing end; the area of shown tiles; the
  area "Hidden". The system row, the sliders, the notifications and the handle are not shown.
- "Done", Escape and the back gesture leave to the expanded shade. A tap outside closes the shade
  as always. Nothing is lost either way, because every drop writes the keys at once; there is no
  "discard".
- Leaving while a tile is lifted cancels that drag first (the tile returns to where it was lifted).
- The shade's vertical pan and the page gesture are off in the edit mode. The mode never survives
  the shade closing, the screen locking or a change of the size class.

**What the areas show.**

- **Stand-ins again, not the tiles.** Each edit tile shows its tile's icon and title in the
  `.quick-toggle` shape, always in the neutral fill, without a subtitle and without the menu arrow.
  The real grid is hidden meanwhile. This is how a tap is kept from toggling: an edit tile has no
  click action and no menu, and the real tile is not on the screen to receive one. The neutral fill
  says "this is the arrangement, not the state".
- **The shown area is one grid without pages**, two columns in portrait, four in landscape, in the
  shown order. Pages would need a hover-at-the-edge page switch during a drag; one continuous grid
  needs none. A hairline after the tiles of the collapsed row, with the caption "Shown when
  collapsed" above the first tile, says what the first places mean. The count is the collapsed
  row's count.
- **The hidden area** sits below under the heading "Hidden", in the same grid, on a recessed
  background. It is never lower than one row, so it is always a target; empty, it shows "Drag tiles
  here to hide them". A flat "Reset" button sits under it, away from "Done".
- A tile the system hides right now (no adapter) is listed, dimmed, and moves like any other. A tile
  whose extension is off is not listed; its id keeps its place in the key.
- When both areas are higher than the sheet, the content scrolls vertically.

**The drag, step by step.**

1. **Touch down** on an edit tile starts the hold timer (`LIFT_HOLD`). The tile gives no feedback
   yet.
2. **Movement beyond `HOLD_SLOP` before the timer ends is a scroll**, not a drag; the timer stops.
   This is why the drag needs the hold: the same finger scrolls the areas.
3. **The timer ends: the tile lifts.** A clone of the edit tile appears in a layer above both areas
   (so nothing clips it), scales to `LIFT_SCALE` over `LIFT_TIME` and gets the lifted style (shadow).
   The edit tile itself stays in the layout, invisible, as the gap. The scroll gesture is off until
   release.
4. **The clone follows the finger one to one**, with the point that was touched staying under the
   finger. No smoothing, no lag: direct manipulation.
5. **The gap moves when the clone's centre enters another slot** of either area, with
   `SLOT_HYSTERESIS` so that a finger resting on a border does not flip it back and forth. The tiles
   between the old and the new gap slide to their new slots over `SLIDE_TIME`; a slide that is still
   running retargets from where it is. Crossing into the hidden area closes the gap above and opens
   one below, with the same slide; the areas change height with it.
6. **Near the top or bottom edge** (`EDGE_ZONE`) the content scrolls by itself, faster the nearer
   the finger is to the edge, up to `EDGE_SPEED`.
7. **Release: the clone settles into the gap** on a spring that starts with the finger's velocity
   (`DROP_SPRING`), scaling back to 1; then the clone goes and the edit tile shows. The keys are
   written at release, not after the settle, so a quick second drag never works on stale state.
8. **Cancel** (Escape, a cancelled touch sequence, a second finger): the gap returns to the origin
   and the clone eases back there over `SNAP_BACK_TIME`. No key changes.

One tile is dragged at a time; other touches are ignored while one is lifted.

**What a drop writes.** The order key becomes: the shown tiles in their order, then the hidden ones
in theirs, with ids that name no tile kept after their predecessors. The hidden key becomes the ids
of the hidden area. "Reset" resets both keys and the areas rearrange with the slide.

**Animation parameters** (proposals; the 6T decides the feel):

| Name | Proposal | Where it comes from |
| --- | --- | --- |
| `LIFT_HOLD` | 300 ms | Between the app grid's 200 ms drag hold and Clutter's long-press time (500 ms by default). Shorter than a context-menu long press, because nothing else waits on the hold here. |
| `HOLD_SLOP` | 16 px | `AdwSwipeTracker`'s drag threshold, as Priel's vocabulary records it. |
| `LIFT_SCALE` | 1.06 | "Slight", as the owner asks. The shadow is the lifted style class, switched, not animated. |
| `LIFT_TIME` | 200 ms, ease out | The shell's default easing (`EASE_OUT_QUAD`). |
| `SLIDE_TIME` | 250 ms, ease out | libadwaita's tab reorder, as Priel's vocabulary records it. |
| `SLOT_HYSTERESIS` | a quarter of a tile's shorter side | To be tuned on the phone. |
| `EDGE_ZONE`, `EDGE_SPEED` | 48 px, up to 600 px/s | To be tuned on the phone. |
| `DROP_SPRING` | damping ratio 1.0, stiffness 400, mass 1 | libadwaita's sheet spring is 0.8 and 400 (Priel's concept); 1.0 here so a tile does not bounce in its slot. |
| `SNAP_BACK_TIME` | 250 ms | `dnd.js`, `SNAP_BACK_ANIMATION_TIME`. |
| Enter and leave the mode | 200 ms crossfade | The shell's default easing. |

All durations go through the shell's `ease()` or are multiplied by `St.Settings.slow_down_factor`,
the spring included.

**Reduced motion** (`St.Settings.enable_animations` off): the lift does not scale, the neighbours
jump to their slots, the drop and the cancel place the tile at once, the mode switches without a
crossfade. The clone still follows the finger and still carries the lifted style, because that is
the manipulation itself, not an animation.

**Touch targets.** An edit tile is as large as a tile (half the sheet's width in portrait), and the
whole tile is the handle; there is no small grip to hit. "Done", "Reset" and the edit button get a
hit area of at least 44 logical pixels a side (a proposal; check with large text). The hairline and
the captions take no input.

**Other ways than the drag** (HIG: every gesture has another way), one state machine for all:

- **Keyboard.** Arrow keys move the focus between edit tiles in both areas. Space or Enter picks the
  focused tile up (the lifted look), arrows move it slot by slot, also across into the other area,
  Space or Enter drops it, Escape puts it back. Tab reaches "Done" and "Reset".
- **Tap, then tap.** A tap on an edit tile picks it up in place; a tap on another tile moves it to
  that slot, a tap on the hidden area's background hides it, a tap on itself puts it down. This
  serves a pointer, switch access and anyone who cannot hold and drag.
- **Screen reader.** An edit tile's accessible name carries title, place and area ("Wi-Fi, 1 of 9,
  shown"); a move announces the new place.

**Priel and Ebb.** Checked in the checkout of `atoll-os/priel` at `9d6dd07` (there is no such
repository under `gjsify`): Ebb builds as a static library inside Priel; its spring, velocity,
rubber band and decision code is plain C without GTK, but it has no typelib of its own (the only
`generate_gir` is Priel's, which links GTK and libadwaita), and `EbbLongPress` takes a `GtkWidget`.
So nothing of Ebb loads in gnome-shell today. This plan therefore ports the behaviour, not the
code:

- `shademotion.js` holds a spring with velocity handoff with the same parameters as Ebb's
  (damping ratio, stiffness, mass, start velocity), as pure JS without Clutter, and the constants
  above. The finger's velocity comes from the Clutter gesture.
- The vocabulary is Priel's: hold, slop, lift, settle, cancel. The same names and, where both have
  the value, the same numbers, so the shade and a Priel app feel alike. Not compared: Priel's
  Adwaita preset values, which this revision did not read.
- A GLib-only `EbbCore` typelib that both could load is a possible follow-up in Priel. Whether it
  would load in gnome-shell is unverified, and nothing here waits for it.

**How the drag is built.** On the fork's Clutter gesture classes, attached to the edit area, never
to the real tiles. Unverified: whether a `Clutter.LongPressGesture` can hand the same touch sequence
to a pan in this Clutter. The first spike of phase 4 answers it; the fallback is the shell's
`DND.makeDraggable()` with `timeoutThreshold` and the clone as drag actor, as the app grid does.

### 6. The desktop

The desktop is unchanged: there the notifications are in the calendar, and the menu is as GNOME
ships it, apart from following the two keys.

- **The code asks `Main.layoutManager.size_class === SizeClass.XSMALL`**, as the shade already does
  for the top bar's row and the full-width sheet. Outside that class there is no collapsed state, no
  handle, no pages and no edit button: the shell's layout manager stays on the grid. The collapse
  belongs to the layout that puts the notifications under the tiles, and that layout is chosen by
  the size class.
- **Not `isHandset()`, although the code is now in the extension.** `isHandset()` is the
  extension's notion of the device (logind's chassis, with a `chassis` key to override). The shade
  parts change a layout the shell chose by its size class; if the two disagree, the shade must
  follow the layout the user sees.
- A change of the size class while the shade is open (a monitor plugged in) closes the shade.

### 7. Between the states: one layout that changes shape

The first version showed the row and the grid as two layouts and faded one into the other. The owner's
word on it: the small view is good, but it is a different layout that changes by a fade, instead of the
view changing as you pull. So a button of the row now is the grid's tile, on its way.

- **The real tiles, laid out in every state by the one layout manager** (`shadelayout.js`), not
  clones or stand-ins moved by transforms. There is one actor per tile, so an icon cannot double or
  blink, a tap, the focus and the checked state need no second path, and the ends are the resting
  states by construction. It also removed the stand-ins, their bindings and the fade.
- **`expansion` is all the state there is.** `shademorph.js` is the maths alone: from the rows of the
  grid, the width and `expansion` it gives every tile's place, size and how much of it shows. It has
  no memory, so the way back is the way there, and a finger can catch the shade anywhere.
- **The row parts first, then widens.** In a straight line from the row to a grid of two columns the
  tiles would cross. So the tiles that end in different rows of the grid part downwards first, the
  lowest at the sheet's edge and one to one with the finger; once the rows are clear of each other the
  tiles slide to their columns and widen.
- **The rest is uncovered by the edge.** The rows below the first ones and the dots stand in their
  place and come in one after the other as the sheet's edge passes them. The system row and the
  sliders come in from above, with the tiles that make room for them.
- **The inside of a tile** is laid out as wide as in the grid at every step (`TileMorph`,
  constraints on the content), so the icon stands still in it and no title is ellipsized again. The
  title and the menu arrow fade in once there is room for them. The tile's own style draws the
  background, and it is round in both states, so colour and corners have nothing to change to.
- **The first page is the row's.** Collapsing from another page slides the pages back to the first
  over the first half of the way.
- **The release and a tap on the handle** run the same number on a critically damped spring
  (`shademotion.js`) that starts with the finger's velocity and stops at the stage.

**What it costs.** Transforms of clones were the other choice, because they need no layout. But the
notifications hang on the sheet's edge, so the sheet's height has to change on every frame either
way, and that is most of the layout: moving the tiles by transforms alone took 0.17 ms of layout per
frame, with the sheet's height changing too it took 3.6 ms.

Measured on 2026-12-22 with GNOME Shell Mobile 51.2.mobile.8, headless at 360x780 with software
rendering, on a desktop computer that did other work too. The old and the new code ran side by side
on four cores each, three rounds of 240 frames; the numbers are the middle one of the three rounds'
medians per frame, in ms. They are good for comparing the columns and say nothing about the 6T.

| | the fade (before) | the tiles laid out (now) | transforms and the sheet's height |
| --- | --- | --- | --- |
| no notifications: layout | 2.5 | 1.9 | 2.1 |
| no notifications: whole frame | 6.5 | 5.5 | 6.6 |
| 20 notifications: layout | 7.4 | 6.6 | 6.1 |
| 20 notifications: whole frame | 18.1 | 16.7 | 15.1 |

So it costs no more than the fade did, and clones would save a tenth of a frame at the most, with the
long list, where the list itself is the cost. The layout keeps what the tiles measured until one of
them changes; before that a frame computed the grid 7.6 times over, at about 0.12 ms each.

Tests: `shade-geometry.sh` (the maths alone, eleven grids: every way monotonic, nothing overlapping,
outside or cut), `shade-morph.sh` (the shell with a finger, at 360x780 and 780x360). Not looked at yet:
right-to-left (the code mirrors, no test does), large text, the 6T.

## Phases

Each phase is one pull request in `atoll` with its test added to
`.github/workflows/mobile-shell.yml`. No phase moves `SHELL_COMMIT`. The existing
`quicksettings-pull.sh`, `gestures.sh`, `lockscreen-swipe.sh` and `powerkey.sh` stay green in every
phase. New strings have English msgids and the German catalogue from the start.

**Phase 1: tile ids, order and visibility.** `shadetiles.js`.
- The two keys with the default order, the id table, `tileId` in `stayawaketoggle.js` and
  `flashlighttoggle.js`, the resolved order applied to the grid's children and followed live, the
  visibility rule, the undo in `disable()`.
- Test `atoll/tests/shade-tiles.sh` with `shade-tiles.js`, on the fork and on Debian's shell: the
  default order shows; an order key reorders; a hidden id hides and a system-hidden tile stays
  hidden when the key shows it; an unknown id is ignored and kept; a tile added later goes after
  the ordered ones; the system row and the sliders do not move; a large monitor follows the keys;
  disabling the extension restores the shell's order. On the fork only: every built-in toggle
  resolves through the id table.
- Default order, confirmed by the owner (2026-12-18): Wi-Fi, mobile data, Bluetooth,
  Flashlight, Auto Rotate, Do Not Disturb first (the collapsed row), then Airplane Mode, Hotspot,
  Stay Awake, Dark Style, Night Light, Power Mode.

**Phase 2: the collapsed state and the gestures.** `shadecollapse.js`.
- A spike first, half a day, thrown away: take over `menu._panGesture`'s handlers, swap the grid's
  layout manager and back, find the list's gesture. Its result picks between the first choice and
  the fallback in decision 1's table, or asks for a seam.
- The shape check, the three states, the layout manager (one page for now), the collapsed row with
  its stand-ins, the handle, the direction rule, the list rule, the menu rule.
- Test `atoll/tests/shade-collapse.sh` with `shade-collapse.js` (360x780, built on
  `headless-shell.sh` like `quicksettings-pull.sh`). State and layout: the shape check passes on the
  fork; the shade opens collapsed; the row holds the first tiles and as many as the formula gives; a
  stand-in follows its tile's checked state and a tap on it toggles the tile; opening a tile's menu
  expands first and the menu sits under its tile's row; the handle toggles; closing resets; a large
  monitor has no row and no handle and the shell's own layout manager; with a private field removed
  by the test, the parts stay off and the shade still opens. Touch: a pull from the top bar ends
  collapsed, a long one too; a pull on the shade expands; a push up collapses; another closes; with
  notifications that fill the list, a pull on the list at its top expands, a push on the expanded
  shade's list collapses and does not scroll, a push on the collapsed shade's list scrolls; the
  same stages over the lock screen, and the lock screen's swipe up still unlocks; the power key
  reaches its handlers with the shade collapsed and expanded; `disable()` leaves the shell's shade.
- Phone check 1 (below).

**Phase 3: pages.** `shadepages.js`.
- The pager in the layout manager, the dots' row, the horizontal gesture, focus bringing a page into
  view.
- Test `atoll/tests/shade-pages.sh` with `shade-pages.js`: more tiles than a page holds give two
  pages and dots; fewer give one page and no dots; the pager's height is the same on both pages;
  the order runs across the pages; a menu opens from a tile on the second page; a sideways swipe on
  the tiles changes the page; a vertical one on the same tiles still collapses; a tap on a dot
  changes the page; the shade reopens on the first page; landscape (780x360).
- Phone check 2.

**Phase 4: the edit mode.** `shadeedit.js`, `shademotion.js`.
- A spike first: the hold-then-drag in one touch sequence (decision 5, "How the drag is built").
- 4a, the mode without the drag: the edit button, the header, the two areas with their stand-ins,
  "Done", "Reset", the keyboard and the tap-then-tap ways, the writes. This alone lets the owner
  rearrange the shade on the phone.
- 4b, the drag: hold, lift, follow, sliding neighbours, edge scroll, spring drop, cancel, reduced
  motion.
- Test `atoll/tests/shade-motion.js`, plain gjs without a shell: the spring ends at its target and
  at rest; a start velocity gives the first step that velocity; critical damping does not cross the
  target; the duration is finite.
- Test `atoll/tests/shade-edit.sh` with `shade-edit.js` (virtual touchscreen, 360x780):
  - the edit button enters, "Done" and Escape leave; no edit button over the lock screen; closing
    the shade leaves the mode;
  - a tap on an edit tile changes no tile's checked state and opens no menu;
  - **the drag sequence**: touch down on the third tile, hold past `LIFT_HOLD`, move in steps to the
    first slot, release; the order key has the third id first. Mid-drag: the layout's slot of the
    neighbours has changed, the lifted clone exists, the real tile still has the grid as parent, and
    the keys are still unchanged;
  - a drag into the hidden area writes the hidden key and the tile leaves the shade; a drag back out
    puts it at the slot it was dropped on;
  - a touch that moves before `LIFT_HOLD` scrolls and changes no key;
  - Escape and a cancelled touch during a drag change no key;
  - keyboard: pick up, arrows, drop writes the same key as the drag; tap-then-tap likewise;
  - an id without a tile survives a write after its predecessor; "Reset" restores the defaults;
  - **reduced motion**: with `org.gnome.desktop.interface enable-animations` off, the same drag
    sequence writes the same keys, no tile or clone has a running transition at any step, and the
    clone's scale stays 1.
- Phone check 3.

**Phone checks on the 6T**, each with screenshots attached to #115, done by the owner or a session
the owner allows on the phone:

1. After phase 2: collapsed with no, three and many notifications; expanded; over the lock screen;
   over a full-screen app; landscape; the number of buttons in the row; the power key in both states.
2. After phase 3: both pages, the dots, landscape, a menu from the second page.
3. After phase 4: the edit mode in portrait and landscape; the feel of the hold, the lift, the
   slide and the drop, with a screen recording; a reorder and a hide seen in the collapsed row; a
   scroll that must not lift a tile; an extension's tile turned off and on again; large text.

Hotspot (#146) needs nothing from this plan beyond phase 1's `tileId`; it can land before or after.

## Risks and what the phone has to show

- **Private fields.** The extension replaces the grid's layout manager and takes over a gesture's
  handlers. The shape check, the tests against the built fork and the undo in `disable()` contain
  it, but the price of "extension where possible" is that a rebase can turn the shade parts off
  until the extension follows. The two seams in decision 1 are the way back to a smaller surface.
  Phase 2's spike confirmed the three (see the last items of this list).
- **Not upstreamable in this form.** An extension part does not go upstream. If GNOME Shell Mobile
  wants a collapsing shade, the tests and the behaviour carry over, the code does not.
- **The hold.** 300 ms is a guess between two precedents. Too short lifts tiles while scrolling,
  too long makes rearranging several tiles tedious. The phone decides; the value is one constant.
- **Frame times during a drag.** Sliding neighbours, a changing area height and a scroll at once,
  on the 6T. The slides move by translation and lay out once at the end; measure before trusting it.
- **The lifted shadow.** St draws a box shadow from the stylesheet and it does not animate with the
  scale. If the switch looks hard, the fallback is a shadow actor under the clone whose opacity
  eases.
- **The feel of one stage per gesture.** Whether ending the first pull at collapsed reads as
  deliberate or as the shade stopping short. If it reads as stopping short, the change is contained:
  let the top bar's pull go on into the expansion after the sheet is fully in. Decide on the phone,
  not before.
- **Frame times while expanding.** The tile area changing height relays out the notification list on
  every frame. Decision 7 has the numbers of a headless shell on a desktop; measure on the 6T with many
  notifications. The fallback is to move the list by translation during the drag and lay out once at
  the end.
- **The row's count and touch targets.** Six buttons at 360 wide is arithmetic from the theme's
  variables, not a measurement; `$scalable_icon_size` scales with the text size. Check the count and
  the hit rate with large text.
- **Gesture arbitration on a real touchscreen.** The headless tests draw straight lines. Diagonal
  starts on the tiles (page or collapse), a push that begins on a notification (dismiss sideways,
  scroll, collapse), a hold with a trembling finger and palm touches need the phone.
- **The height the top bar's pull slides by** is read in a `before-paint` handler marked FIXME. The
  shade must be back in the collapsed state before `open()` lays out, or the first frame of a pull
  uses the expanded height. From an extension this is a matter of resetting on `menu-closed`, not on
  open.
- **The id table.** A built-in class renamed upstream fails phase 1's test at the rebase, which is
  the intent. A third-party tile renamed by its extension counts as new and moves to the end.
- **Tiles while locked.** This plan keeps each indicator's own behaviour and did not read all of
  them. The lock screen cases of `shade-collapse.sh` list what each tile does when tapped locked;
  anything surprising is its own issue.
- **Phase 2's spike answered the reach questions** (measured 2026-12-19 in a headless GNOME Shell Mobile
  51.2.mobile.8 at 360x780, in debian:sid on amd64; `atoll/spike/shade-collapse/SPIKE.md` on the branch
  `shade-spike`, and #115). The first choice of decision 1 holds; neither the fallback nor a fork seam is needed.
  Three things change in this plan:
  - The shape check names the fields as they are: the overlay placeholder is
    `menu._grid.layout_manager._overlay` (not `menu._overlay`), the list's pan gesture hangs on
    `menu._messageList._scrollView`, and `menu._boxPointer` is needed too.
  - `column-span` does not survive a layout manager swap: the spans are copied out before the swap and written back
    on swapping back, from the extension's own layout.
  - A long press on a toggle under touch gives a click, not `popup-menu` (a plain toggle even switches). The
    collapsed stand-ins need their own `Clutter.LongPressGesture` for the menu rule of decision 2.
  What the spike measured: `signal_handler_block` stops `_panGesture`'s four handlers, own handlers run and
  `unblock` returns them with the same ids; the swap keeps the menus' place; the list's gesture is found through
  `get_actions()` as the unnamed one with a `may-recognize` handler, and `enabled = false` on it sends a push up to
  the sheet (the gesture named "StScrollView pan" must not be touched, or the shell logs CRITICALs).
- **Still unverified:** that the volume slider's output menu opens with two outputs (the headless shell has no audio
  device; only its construction was read); that phase 1 holds on the Debian CI leg's gnome-shell 51.0-4+b1; which
  test #145 added for the power key over the shade (none was found in `powerkey.sh`).
