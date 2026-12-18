# Plan: the collapsible quick-settings shade

Issue: [#115](https://github.com/atoll-os/atoll/issues/115). Related: #146 (Hotspot tile), #55 (audio
output chooser), #106 (speaker toggle in calls), #113 (GNOME Settings fork), #145 (power key with the
shade down).

This is a plan. Nothing in it is built or measured yet. Every number that depends on the theme or on
the 6T is marked as something a test or the phone check has to confirm.

## What the code looks like today

Read at `atoll-os/gnome-shell-mobile`, branch `atoll-51`:

- `js/ui/quickSettings.js`, `QuickSettingsMenu`: one sheet (`this.box`) holding `_innerBox`, a vertical
  box of three children: `_panelBox` (clones of the top bar, phone only), `_grid` (every item, laid
  out by `QuickSettingsLayout`, two columns, four in landscape) and `_messageList` (a
  `Calendar.CalendarMessageList`, the notifications).
- Two pan gestures move the sheet. The top bar's (`panel.js`, `_panGesture`) calls
  `panelPanBegin/Update/End` and slides the sheet in by `box.translation_y`. The sheet's own
  (`_panGesture` on `_boxPointer`) slides it out again when pushed up.
- The notification list scrolls through its own pan gesture, which steps aside (`_panMayRecognize`
  returns false) when the list is at its top and the finger moves down, or at its bottom and the
  finger moves up. The lock screen's swipe up depends on that.
- The shade tells phone from desktop by `Main.layoutManager.size_class === SizeClass.XSMALL` and by
  the `#uiGroup.xsmall` style class.
- Items have no identity. `panel.js` inserts the built-in ones in a fixed order; an extension adds
  its own through `addExternalIndicator()`, which places them before the background-apps item.
- The `unlock-dialog` session mode has `quickSettings` in its panel, so the shade opens over the lock
  screen.
- The fork has shell tests in `tests/shell/*.js`, listed in `tests/meson.build`
  (`quickSettingsPanelClone`, `flashlightToggle`, `lockScreenNotifications`).

Atoll's side: `shell-atoll/` adds tiles through `addExternalIndicator()` (`stayawaketoggle.js`,
`flashlighttoggle.js`). `atoll/tests/quicksettings-pull.sh` pulls the shade down with a virtual
touchscreen at 360x780; `.github/workflows/mobile-shell.yml` runs it against the built shell.

## Decisions

### 1. Where it lives

**The shade's behaviour is a patch series in gnome-shell-mobile, not a `shell@atoll` part.** The
states, the gestures and the layout are private parts of `QuickSettingsMenu` and
`CalendarMessageList`. An extension would have to replace `_panBegin`, `_panEnd`, the layout manager
and the list's `_panMayRecognize` from outside, and would break at every rebase without a test in
the fork noticing. The fork has the test harness for it, and the change is shaped to go upstream.

**The settings are two keys in the fork's `org.gnome.shell` schema**
(`data/org.gnome.shell.gschema.xml.in`), next to `app-picker-layout-mobile`, which is the same kind
of key:

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `quick-settings-tile-order` | `as` | `[]` | Tile ids in the order they show. Empty: the shell's built-in order. |
| `quick-settings-hidden-tiles` | `as` | `[]` | Tile ids that do not show. |

The fork owns the schema, because the shell reads it and must work without Atoll's extension. Two
keys instead of one, so that a hidden tile keeps its place and comes back where it was. Atoll sets
its own default order in a schema override (`atoll/session/96_atoll-quick-settings.gschema.override`),
as it does for the screen lock.

**Tiles get an id.** `QuickSettingsItem` gets a `tile-id` property. The fork gives every built-in
toggle one, named after what it does (`wifi`, `bluetooth`, `auto-rotate`, …; the full list goes into
the key's description). An extension sets `item.tileId` after it made the item, with its own prefix:
`atoll.stay-awake`, `atoll.flashlight`, `atoll.hotspot`. Setting it after construction, as a plain
assignment, keeps `shell@atoll` working on a shell without the property (Debian's gnome-shell in CI).
A tile without an id falls back to its GObject type name, which holds as long as the class keeps its
name.

**What counts as a tile.** The toggles: items of column span 1. The system row, the sliders and the
background-apps item are not tiles; they keep their fixed places and the keys do not name them.

**How the shell resolves the keys.** The shown order is: the ids of the order key that exist now, in
that order; then every existing tile the key does not name, in the order the shell inserted it;
minus the hidden ones. The shell never writes the keys. An id that names no tile now (an extension
that is off) stays in the key and takes its place again when the tile returns.

**The keys apply in every size class**, the collapse and the pages only on the phone. Which tiles
show is a preference about the tiles, not about the form factor, and with the empty defaults a
desktop is as GNOME ships it.

### 2. The collapsed row

- **One row of icon-only buttons, the first tiles of the shown order.** No second list and no
  separate key: what is first in Settings is what the collapsed row shows. A tile the system hides
  (no Bluetooth adapter) gives its place to the next one.
- **The count follows the width**, clamped to 4 to 8:
  `floor((row width + minimum spacing) / (button size + minimum spacing))`, with the button as high
  as a toggle is today (`$scalable_icon_size * 3`) and the spacing `$base_padding`. The row then
  spreads the buttons evenly. At the 6T's logical width of 360 this should give six in portrait; the
  test asserts the formula against the allocated sizes, and the phone check confirms the number. A
  fixed count would either waste the landscape width or crowd a narrower phone.
- **Icon only**, round, in the toggle's own colours: accent when on, the neutral fill when off. The
  title is the accessible name. A subtitle (the Wi-Fi network's name) shows only expanded.
- **The buttons are stand-ins, not the tiles moved.** Each binds to its tile's icon, checked state,
  visibility and sensitivity, and a tap activates the tile. The tiles stay in the grid, so an
  extension's tile and its signal handlers are never reparented.
- **A tap does what a tap on the tile's label half does expanded.** For Wi-Fi, Bluetooth and Hotspot
  that is on and off. The same icon never does two things depending on the state of the shade.
- **A menu never opens over the collapsed row.** A long press on a collapsed button (the existing
  `popup-menu` signal), or any tile that opens its menu by itself, expands the shade first and opens
  the menu there. The menu's overlay is placed relative to the grid, so this is also the only place
  it can sit correctly. One rule in `_completeAddItem`'s `open-state-changed` handler covers every
  tile, Hotspot included.
- **The sliders and the system row show only expanded.** The volume has its keys; brightness and
  the power buttons are one pull away. This is what gives the notifications the room.

How the related issues fit:

- #146 Hotspot: a `QuickMenuToggle` in `shell@atoll` with `tileId` `atoll.hotspot`. Collapsed, a tap
  turns it on or off (or opens Settings when no hotspot is set up, as the issue says); a long press
  expands and shows its menu. Atoll's default order decides whether it is in the first row.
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
- **The second pull expands.** The sheet's own pan gesture gets a direction at its start. Down while
  collapsed drives an `expansion` value from 0 to 1, one to one with the finger over the difference
  between the two heights; up while expanded drives it back; up while collapsed is today's closing.
  On release, position and velocity pick the nearer stage of the two, with the thresholds the
  closing already uses (three quarters of the way, or a flick). A flick does not skip a stage.
- **A handle sits under the tiles**, a short pill as on Adwaita's sheets. It shows that the tiles
  pull out, and a tap or Enter on it toggles the state, so nothing depends on a gesture alone (HIG:
  every gesture has another way).
- **The notification list.** The list keeps scrolling by its own gesture and keeps stepping aside at
  its ends. That gives, without new code: a pull down on a list at its top expands the tiles; a push
  up on a list at its bottom, or on one too short to scroll, collapses or closes. One new rule: while
  the shade is expanded, a push up that begins on the list collapses the tiles first instead of
  scrolling. Expanded, the list has little or no height, and the finger pushing the notifications up
  is asking for them. The menu sets a flag on the list for this, read in `_panMayRecognize`.
- **The scroll position does not drive the collapse.** The list's height changes while the tiles
  collapse, so a collapse tied to the scroll position would move the content under the finger that
  is scrolling it. The gesture rule above gives the same result without that loop.
- **The lock screen.** The shade works over the lock screen with the same three states and the same
  order and visibility. What a tile may do while locked stays each indicator's own decision, as
  today. The shade offers no way to edit while locked, since editing is in Settings. The lock
  screen's swipe up keeps working, because the list's stepping aside at its ends is unchanged;
  `lockscreen-swipe.sh` guards it.
- **The power key (#145).** Neither state adds a grab or changes the sheet's modality; the pan
  gestures only move actors. The gate presses the power key with the shade collapsed and expanded.
- **Without animations** (`St.Settings.enable_animations` off) the states switch at once.

### 4. The expanded grid

Top to bottom: the top bar's row, the system row, the sliders, the tiles, the page dots, the
background-apps item, the handle, the notifications.

- **Pages, sideways, not scrolling.** Every vertical movement on the shade already has a meaning
  (expand, collapse, close, scroll the notifications). A vertically scrolling grid would add a
  fourth and make the others depend on where the grid's scroll stands. The horizontal axis is free
  in the tile area, and GNOME's app grid is the precedent for pages with dots.
- **A page holds up to four rows in portrait (eight tiles) and two in landscape (eight tiles)**,
  fewer where the screen is too short for the sliders and the rows together. The pager keeps the
  height of a full page on its last page, so nothing below it moves when the page changes.
- **The dots are `PageIndicators`** (`js/ui/pageIndicators.js`), reactive: a tap goes to that page.
  With one page they do not show. Keyboard focus moving onto a tile brings its page into view.
- **The page gesture is a `Clutter.PanGesture` on the X axis**, like every other gesture in the
  shade; the axis keeps it apart from the vertical ones. The shade opens on the first page.
- **The look** uses what the theme has: `.quick-toggle` for the tiles and the collapsed buttons, the
  page indicator's style for the dots, the sheet's own background. No new colour, no new shape
  beyond the handle. Between the states the row fades out as the grid fades in while the tile area
  grows; the layout is one container whose height follows `expansion`.
- **A tile's menu on a later page** opens over the grid as on the first; the overlay's placeholder
  stays the grid's child. The pages test covers it.

### 5. Editing

**Editing is in Settings only; the shade has no edit mode.** The owner decided on Settings. GNOME
Shell has no edit mode in the quick settings, a second editor in the shell would double the code and
the tests, and a drag-to-reorder mode would be a fifth meaning for a finger on the tiles.

- **A panel of its own, "Quick Settings"**, in `atoll-os/gnome-control-center`, as one patch branch
  (`quick-settings-panel`). A self-contained panel directory rebases with fewer conflicts than a
  group added to an existing panel, and "Quick Settings" is GNOME's own name for the thing. The
  panel shows only where the shell exports the tile list (below), so GNOME Settings on a shell
  without the patch is as upstream.
- **One list, built like the Search panel's list of search results**: a row per tile with its icon
  and title, a drag handle, a menu with "Move Up" and "Move Down", and a switch for whether it
  shows. That pattern is already in GNOME Settings and already works by touch, pointer and keyboard.
  A line above the list says that the first tiles show when the quick settings are collapsed. A
  "Reset" button resets both keys.
- **The owner sets two things per tile: whether it shows and where.** The panel writes the whole
  order (every tile it lists, hidden ones too) and the hidden list.
- **The shell tells Settings which tiles exist.** Settings cannot know an extension's tiles, their
  titles or icons. The shell exports, on its own bus name, the interface
  `org.gnome.Shell.QuickSettingsTiles`: a method `ListTiles()` returning `a(ssvb)` (id, title, the
  icon as a serialized `GIcon`, whether the system shows it now) and a signal `TilesChanged`. A
  serialized icon carries a file icon such as Stay Awake's as well as a themed one.
- **Tiles that come later** (a new extension tile, Hotspot once #146 lands) are not in the order
  key, so they show, after the tiles the owner ordered: on the last page, never pushing anything out
  of the collapsed row. In Settings they are at the end of the list, switched on.

Priel was not read for this plan. The shell side cannot use it either way (the shade is St and
Clutter); the Settings side has the pattern it needs in GNOME Settings itself.

### 6. The desktop

The desktop is unchanged: there the notifications are in the calendar, and the menu is as GNOME
ships it.

- **The code asks `Main.layoutManager.size_class === SizeClass.XSMALL`**, as the shade already does
  for the top bar's row and the full-width sheet. Outside that class there is no collapsed state, no
  handle and no pages: `expansion` stays 1 and the grid is the plain grid. The collapse belongs to
  the layout that puts the notifications under the tiles, and that layout is chosen by the size
  class.
- **Not `shell@atoll`'s `isHandset()`.** That is the extension's notion (logind's chassis, with a
  handset as the fallback and a `chassis` key to override). A patch in the shell cannot depend on an
  extension, and the layout manager already weighs the chassis and the touch mode in
  `_isHandheld()`. The two can disagree on a machine whose `chassis` key is overridden; the shade
  then follows the shell's layout, which is the one the user sees.
- A change of the size class while the shade is open (a monitor plugged in) closes the shade.

## Phases

Each phase is one pull request to the fork with its shell test and a row in `PATCHES.md`, followed
by the pull request in `atoll` that moves `SHELL_COMMIT` in `mobile-shell/build.sh` and adds the
Atoll test to `.github/workflows/mobile-shell.yml`. The existing `quicksettings-pull.sh`,
`gestures.sh`, `lockscreen-swipe.sh` and `powerkey.sh` stay green in every phase.

**Phase 1: tile ids, order and visibility.** Branch `quick-settings-tile-order`.
- Fork: the `tile-id` property, the ids of the built-in toggles, the two keys, the resolved order
  applied to the grid and followed live when a key changes.
- Fork test `tests/shell/quickSettingsTileOrder.js`: the empty keys give today's order; an order
  key reorders; a hidden id hides; an unknown id is ignored and kept; a tile added later goes after
  the ordered ones; the system row and the sliders do not move; a large monitor follows the keys too.
- Atoll: `tileId` in `stayawaketoggle.js` and `flashlighttoggle.js`, the schema override with the
  default order. Test `atoll/tests/shade-tiles.sh` with `shade-tiles.js`: with `shell@atoll` running,
  Atoll's tiles have their ids, the override's order shows, and a key change moves and hides them.
- The owner confirms the default order before this merges. Proposal: Wi-Fi, mobile data, Bluetooth,
  Flashlight, Auto Rotate, Do Not Disturb first (the collapsed row), then Airplane Mode, Hotspot,
  Stay Awake, Dark Style, Night Light, Power Mode.

**Phase 2: the collapsed state and the gestures.** Branch `quick-settings-collapse`.
- Fork: the three states, the collapsed row with its stand-in buttons, the handle, the direction
  rule in the sheet's pan gesture, the list's flag, the menu rule.
- Fork test `tests/shell/quickSettingsCollapse.js` (state and layout, no touch): the shade opens
  collapsed on a phone-sized monitor; the row holds the first tiles and as many as the formula
  gives; a stand-in follows its tile's checked state and a click on it toggles the tile; opening a
  tile's menu expands first; the handle toggles; closing resets; a large monitor has no row and no
  handle and the same grid as before the patch.
- Atoll test `atoll/tests/shade-collapse.sh` with `shade-collapse.js` (touch, 360x780, built on
  `headless-shell.sh` like `quicksettings-pull.sh`): a pull from the top bar ends collapsed, a long
  one too; a pull on the shade expands; a push up collapses; another closes; with notifications
  that fill the list, a pull on the list at its top expands, a push on the expanded shade's list
  collapses and does not scroll, a push on the collapsed shade's list scrolls; the same stages over
  the lock screen, and the lock screen's swipe up still unlocks; the power key reaches its handlers
  with the shade collapsed and expanded.
- Phone check 1 (below).

**Phase 3: pages.** Branch `quick-settings-pages`.
- Fork: the pager, the dots, the horizontal gesture, focus bringing a page into view.
- Fork test `tests/shell/quickSettingsPages.js`: more tiles than a page holds give two pages and
  dots; fewer give one page and no dots; the pager's height is the same on both pages; the order
  runs across the pages; a menu opens from a tile on the second page; portrait and landscape.
- Atoll test `atoll/tests/shade-pages.sh` with `shade-pages.js`: a sideways swipe on the tiles
  changes the page; a vertical one on the same tiles still collapses; a tap on a dot changes the
  page; the shade reopens on the first page; landscape (780x360).
- Phone check 2.

**Phase 4: the tile list on the bus.** Branch `quick-settings-tiles-dbus`.
- Fork: `org.gnome.Shell.QuickSettingsTiles` and its XML in `data/dbus-interfaces/`.
- Fork test `tests/shell/quickSettingsTilesDBus.js`: `ListTiles()` names every tile with id, title
  and an icon that deserializes; a hidden tile is listed; `TilesChanged` comes when a tile is added
  or removed.

**Phase 5: the Settings panel.** Branch `quick-settings-panel` in `atoll-os/gnome-control-center`,
then the pin in `atoll/settings/build.sh`.
- The panel as in decision 5, English msgids, the German catalogue.
- Gate in the fork: a test of the panel's model against a stand-in for the shell's interface and
  GSettings in memory: the list shows the tiles in the resolved order, a move writes the order key,
  a switch writes the hidden key, an id without a tile survives a write, reset clears both, and the
  panel hides when the interface is absent. Where the test goes follows the fork's own test layout,
  which this plan did not read.
- Atoll test `atoll/tests/shade-settings.sh` with `shade-settings.js`: the shell follows the keys
  written the way the panel writes them, live, with the shade open and closed.
- Phone check 3.

**Phone checks on the 6T**, each with screenshots attached to #115, done by the owner or a session
the owner allows on the phone:

1. After phase 2: collapsed with no, three and many notifications; expanded; over the lock screen;
   over a full-screen app; landscape; the number of buttons in the row; the power key in both states.
2. After phase 3: both pages, the dots, landscape, a menu from the second page.
3. After phase 5: the panel, a reorder and a hide seen in the shade, an extension's tile turned off
   and on again.

Hotspot (#146) needs nothing from this plan beyond phase 1's `tileId`; it can land before or after.

## Risks and what the phone has to show

- **The feel of one stage per gesture.** Whether ending the first pull at collapsed reads as
  deliberate or as the shade stopping short. If it reads as stopping short, the change is contained:
  let the top bar's pull go on into the expansion after the sheet is fully in. Decide on the phone,
  not before.
- **Frame times while expanding.** The tile area changing height relays out the notification list on
  every frame. Measure on the 6T with many notifications. The fallback is to move the list by
  translation during the drag and lay out once at the end.
- **The row's count and touch targets.** Six buttons at 360 wide is arithmetic from the theme's
  variables, not a measurement; `$scalable_icon_size` scales with the text size. Check the count and
  the hit rate with large text.
- **Gesture arbitration on a real touchscreen.** The headless tests draw straight lines. Diagonal
  starts on the tiles (page or collapse), a push that begins on a notification (dismiss sideways,
  scroll, collapse) and palm touches need the phone.
- **The height the top bar's pull slides by** is read in a `before-paint` handler marked FIXME. The
  shade must be back in the collapsed state before `open()` lays out, or the first frame of a pull
  uses the expanded height.
- **The fallback id.** A GObject type name changes when an extension renames a class; that tile then
  counts as new and moves to the end. Atoll's own tiles set their ids; third-party ones are the
  exposure.
- **Tiles while locked.** This plan keeps each indicator's own behaviour and did not read all of
  them. The lock screen cases of `shade-collapse.sh` list what each tile does when tapped locked;
  anything surprising is its own issue.
- **The rebase cost.** Four commits in `quickSettings.js`, the file upstream's mobile work changes
  most. Each has its test in the fork, which is what makes the rebase checkable.
- **Assumptions to confirm before phase 2 starts:** that the long press on a toggle emits
  `popup-menu` under touch in this fork; that the volume slider keeps upstream's output menu (for
  #55); which test #145 added for the power key over the shade (none was found in `powerkey.sh`).
