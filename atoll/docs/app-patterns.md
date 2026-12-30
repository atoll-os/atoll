# App patterns: how Atoll's apps behave alike

Binding for work on the apps that Atoll forks or patches. As of 2026-12-25. Which app gets worked on, and why, is in
[mobile-apps.md](mobile-apps.md).

Do the apps feel like one? Mostly. Swiping a row, undo, the main menu, editors, dark style and large text agree in the apps
that Atoll forks. The menu of a long press, the place of the search and the apps without Priel do not yet.

## Rules

They hold for a narrow window (a phone held upright). A wide window keeps GNOME's desktop pattern, and rule 16.

1. **Main menu**: always a sheet, Priel's `MenuSheet`, titled "Main Menu" ("Hauptmenü") in every app. No column of shortcuts, and no
   "Keyboard Shortcuts" entry. Order: the app's own entries, Preferences, Help, About. An entry that is off is left out
   where it is only noise (Files: Undo and Redo). The button has an accessible name.
2. **Touch targets**: at least 44x44 px. A header bar button keeps GNOME's look of 34 px and is 44 px for the finger, so all header
   bars are 46 px high. CSS alone does that: a transparent border and `background-clip: padding-box`
   ([priel#50](https://github.com/atoll-os/priel/issues/50) has the rule and the measurements).
   `priel-touch` does not reach a search bar: Console has a rule of its own for the entry, its cross and the arrows.
3. **Bottom bar**: two to five places as `Adw.ViewSwitcherBar`, icon and text. A bar of actions may be icons alone; each has an
   accessible name. No label is cut at normal text size: use a shorter word.
4. **Search**: where it is the main way through the app, the entry is at the bottom, at the thumb (Contacts, Calls, Maps, Web;
   Software has its tab). Elsewhere it is a button at the top that opens a search bar over the full width, never an entry squeezed
   into the header bar. Leaving it empty closes it. Opening a result closes the keyboard.
5. **Keyboard**: it opens when the person taps an entry or a search button, and not when a page or a sheet opens. Do not
   give an entry the focus on opening (`shell-atoll/oskfocus.js` opens the keys for a field focused after a tap). It
   closes when the entry leaves the screen.
   No `AdwBreakpoint` on the height of a window with a text field: when it switches, libadwaita moves the focus to the
   second widget of the window and the keyboard closes ([#362](https://github.com/atoll-os/atoll/issues/362)). Console
   watches the height of the surface instead.
6. **Sheets**: title in the middle, round close button on the right. A handle only where the sheet has several heights.
   Swiping down and Back close it.
7. **Editors**: Cancel on the left and Save on the right of the header bar ("Add" for something new), the right one highlighted
   (`suggested-action`). The same words in every app, and no second way at the bottom. If the title does not fit between them, leave
   the title out. Ask only if something typed would be lost.
8. **Swiping a row**: to the right writes a message (blue), to the left deletes (red, trash can), with undo. A side without an
   action does nothing; it is never a tap. No second delete button in the row of a narrow window (rule 16 for a wide one).
9. **Long press**: the row's menu, as a sheet with 48 px rows. Selecting several starts with a long press only where that is the main
   use (Files); elsewhere there is a "Select" button.
   A finger cannot scroll a `GtkPopoverMenu`: where there is no sheet, the menu has to fit beside the finger on a phone on
   its side (Console).
10. **Deleting**: at once, with a toast that says what went, and "Undo". The toast is above the bottom bar and the keyboard. Ask first
    only for what cannot be undone. As long as something can be brought back, an "Undo" that works is on the screen, and nothing is
    gone for good before the toast is off the screen. Toasts are shown one after the other, so never give each deletion its own toast
    and clock: what is deleted while the toast shows shares it ("2 calls deleted"), its time starts again, and "Undo" brings
    back all. `Adw.Toast` priority high; delete on `dismissed` plus the time it takes to go away, as its button still works then.
    Closing the window deletes what is waiting, all of it, before the app ends (Clocks, Contacts, Calls).
    With text at 150 % a phone has room for one word beside "Undo" ("Removed"), so the toast has a short form for it. Longer ones are cut.
11. **Adding**: at the bottom, in the thumb's reach, with the word where there is room.
12. **Empty page**: `Adw.StatusPage` with an icon, a sentence, and a button for the first step if there is one. A page that is
    loading shows a spinner, never nothing.
13. **Pull to refresh**: `RefreshView`, only where new content can come. A refresh button stays for other input.
14. **Large text and languages**: at 150 % text in German nothing is wider than 360 px, upright and sideways.
15. **Words**: the same thing has the same name in every app, also in the German translation: "Hauptmenü", "Tastenkürzel",
    "Info zu ..." with the app's name as the app grid shows it. For "Save" take GTK's translation,
    `dgettext ("gtk40", "_Save")`: it exists in the languages an app has not translated. GTK has none for "Add".
16. **Wide windows**: what is only a swipe or a long press on a phone has a visible way in a wide window, such as a delete button
    in the row. Atoll runs on desktops too, and nobody looks for a swipe with a mouse. Bind the button to the narrow
    window, not to the build with Priel. The keyboard gets there as well: Menu key or Shift+F10 opens the row's menu
    (`Priel.ContextBin` does that).
17. **Lists that scroll**: a row that gets another entry does no work that can wait. No menu before it opens, no question to the
    system for each row (which app opens `sms:`), no picture read or decoded again, and none at its full size on the main
    thread. No search through all contacts for each row either: read their numbers once and look a number up. In Calls that search
    parsed 150,050 numbers for 100 new rows and stopped the list for seconds (atoll-os/calls#27). A picture that arrives late must
    not show at the entry the row has by then. Contacts' menu was 84 % of what a row cost; `tests/scroll-bench` in
    atoll-os/gnome-contacts and atoll-os/calls measures an installed app, also on a phone. Priel's part is
    [priel#62](https://github.com/atoll-os/priel/issues/62).

Reasons: the thumb reaches the lower half; iOS and Android put main navigation at the bottom, and sheets, too. 44 px is
iOS's size (Android's is 48), and fits GNOME's header bar of 46 px. GNOME's guidelines ask for undo rather than a question, and for
the switcher of a narrow window at the bottom.

## What each app does today

Yes means: follows the rule. "?" means: not seen. The pictures are from 2026-12-24; rows of apps changed since then say what
their forks have now, which may be ahead of the packages. What is built from which commit is under
[Ready to build](#ready-to-build).

| App | Main menu | Header buttons | Bottom | Search | Swipe | Delete |
| --- | --- | --- | --- | --- | --- | --- |
| Calls | yes | yes | 3 tabs | bottom, on Contacts | both sides | undo |
| Contacts | yes | yes | search and "+" 44 px | bottom | both sides | undo |
| Clocks | yes | yes | "Add", 4 tabs | in the sheet for a place | left | undo |
| Calendar | yes | yes | Today, New Event | button at the top, full width | none | undo |
| Weather | yes | yes | refresh, dots, places | in the sheet, top | left | undo |
| Maps | yes, at the bottom | yes | search 54 px, actions 44 px | bottom | none | at once with "Undo": a route, a layer, a downloaded map; a star is taken back with the same button |
| Web | yes, at the bottom | yes | address, 5 icons; hides on scrolling | bottom | ? | ? |
| Software | yes | yes, also in dialogs | 4 tabs | a tab, entry on top | none seen | ? |
| Files | yes, in the sidebar | yes, the path too | 6 icons | top, replaces the path | none seen | undo |
| Console | yes, at the bottom | yes | header bar | button at the bottom, entry on top | - | - |
| Settings | yes | yes, also in dialogs | search | bottom | none seen | ? |
| Camera | popover, 44 px rows | yes; the modes 34 px | shutter 64 px, others 44 to 48 px | - | between the modes | undo |
| Loupe | yes | yes | 3 groups, 44 px | - | between the pictures | undo |
| Papers | yes, the document menu too | yes | search, page, zoom, 48 px | button at the bottom, entry on top | - | - |
| Sound Recorder | yes | yes | Record | none | none seen | undo |
| Vocalis | yes | yes | Record, 64 px | none | in the list; in an open row the waveform moves | undo |
| Text Editor | yes | yes | none | from the menu, at the bottom | none seen | - |
| Calculator | yes | yes | keypad | none | between the pages of keys | "Clear History" at once, without undo |
| Showtime | yes | yes, also on a video | on a video: sound, speed, position | none | none seen | - |

| App | Editor or sheet | Long press | Row height | Empty page |
| --- | --- | --- | --- | --- |
| Calls | details: close button and title | menu at the finger | 64 | no button |
| Contacts | full page, Cancel and Save on top | menu at the finger | 60 | ? |
| Clocks | sheet, Cancel and Save on top | menu at the finger | alarm 109 | button |
| Calendar | sheet, Cancel and Save on top | same as a tap | 48 | ? |
| Weather | sheet with title and close button | nothing seen | place 61, day 68 | button |
| Maps | handle and title, no close button; a place goes with a swipe down, a route only with its trash can | pin and bar | 44 | no button |
| Web | sheet with title and close button | sheet | - | no button |
| Files | sheet with title and close button | selects | grid | no button |
| Settings | - | ? | 43 in the main list, 55 on a page | - |

Touch targets under 44 px on the first page: Files 12, Contacts 11, Software 9, Calls 8, Settings 2, Clocks, Console and Maps 1,
Calendar and Weather 0, Web 0 to 1. Counted before the forks were changed. (From the accessibility tree; a menu button counts
twice there.)

## Bugs

Seen in the container, sorted by how much they are in the way.

| # | What | App or part | Effort |
| --- | --- | --- | --- |
| B1 | The keyboard stays open after the search is left: Software to another tab or into an app, Contacts from a result to its page. The same without Atoll's extension. Cause, traced in Contacts: `gtk_search_entry_set_key_capture_widget ()` ("just type to search"). GTK's text field then listens on the whole page with its own input context, so text input counts as on wherever the focus is on that page. Without that call the keyboard closes. Software was not traced | GTK, once for all apps: atoll-os/atoll#328 | done, once it is built |
| B2 | The keyboard opens although nobody tapped a field: Contacts after deleting (2 of 2; the toast then lies over the search entry), Weather's places, Calls' Contacts (3 of 3), Settings going back to the list, Web's tab overview. In Contacts the cause was that of B1; after the last result of a search was deleted, GTK also gave the focus to the search, fixed in atoll-os/gnome-contacts#9. Calls with GTK +atoll3 asks for no keyboard when its tab Contacts is tapped, only when the search is (Wayland messages, 2026-12-26). Weather's places opened the keyboard with GTK +atoll2 and do not with +atoll3 (container, atoll-os/gnome-weather#6); Settings does it no longer, also with GTK +atoll2, since `shell-atoll` opens the keys for a text field only. Web was not looked at | GTK, as B1 | Contacts, Calls and Weather done; Web: look again |
| B3 | Contacts: a swipe to the left opened the contact, as a tap would. Calls did the same towards a side that had no action. Gone with Priel 0.0.9 ([priel#49](https://github.com/atoll-os/priel/issues/49)), seen with a virtual touchscreen, and the fork's `finger-test` keeps it. One case is left: a swipe that starts while the on-screen keyboard is open. The keyboard closes, the shell moves the window 20 px under the finger, and Priel takes the swipe for a tap ([priel#57](https://github.com/atoll-os/priel/issues/57)). A tap on a search result is sometimes lost at the same moment (Contacts, 2 of 9 before and 3 of 6 after gnome-contacts#9) | Priel; the shell, which moves the window | small in Priel; shell: look at it |
| B4 | Calculator sideways: the keypad is outside the window. Patch: `patches/gnome-calculator/`, built from #335 on | Calculator (Debian's) | done, once it is built |
| B5 | The camera question of the desktop portal is in English on a German system, and stays above all other apps when the app that asked is gone. Seen with Camera and Decoder, both killed by the test | shell or portal | small to medium |
| B6 | Calendar's undo toast covers "New Event" and "Today" | Calendar | done, once it is built |
| B7 | A white strip around the home bar under dark apps in the light style: Console, Loupe, Camera, Showtime. The strip had the color of the system's style; it takes that of the app since atoll-os/gnome-shell-mobile#44 | shell | done, once it is built |
| B8 | Calls: the main menu button has no accessible name. Fixed in atoll-os/calls#17 | Calls | done, once it is built |
| B9 | Not translated: "Close" in Calendar's event sheet, German since atoll-os/gnome-calendar#7. libadwaita 1.10 looks for the word in the app's translations; Calls, Contacts, Weather and Console missed it as well. Loupe, Papers, Text Editor, Calculator and Showtime do: their sheets say "Close" to a screen reader. Upstream (libadwaita, file by hand): look it up in its own. "Search shortcuts", seen in Web, is libadwaita's window for shortcuts, which a narrow window no longer offers | Calendar, Calls and Contacts done; Weather (atoll-os/gnome-weather#6) and Console (atoll-os/console#4) done, once they are built | done |
| B10 | Files: pulling down with a finger draws a selection rectangle. Since atoll-os/nautilus#7 it scrolls | Files | done, once it is built |
| B11 | A text cursor in the contact's name, sometimes in the event's title. Fixed in atoll-os/gnome-contacts#9 and atoll-os/gnome-calendar#7 | Contacts, Calendar | done, once it is built |
| B12 | Cut at normal size: the path in Files, which begins with a whole name since atoll-os/nautilus#9. Calendar has "Dez 2026" now, Software "Updates" | Files | done, once it is built |
| B13 | The shell's top bar at 150 % text: the clock and the accessibility icon lay on each other when several dots for workspaces were shown. Fixed in atoll-os/gnome-shell-mobile#45 | shell | done, once it is built |

## Deviations

Matters of taste and habit, sorted the same way. The number of the rule says what should hold for all.

| Rule | What differs | Take it from | Where to change it | Effort |
| --- | --- | --- | --- | --- |
| 1 | Camera keeps the popover, with larger rows and no shortcuts. Loupe, Papers, Text Editor, Calculator and Showtime have a sheet since their patches of 2026-12-27; they do not load Priel, so each makes it from its own menu | Files, Web, Settings | Camera | small |
| 2 | Header buttons of 34 px in the apps without a fork or patch | Clocks, Calendar, Weather, Files; for dialogs Settings and Software | once, in Priel's stylesheet ([priel#50](https://github.com/atoll-os/priel/issues/50)); then the apps drop their own sizes. Priel 0.0.9 has it, the class `priel-touch`; Calendar, Calls, Clocks, Console, Contacts, Files, Maps, Settings, Software, Weather and Web use it. It does not reach a button in the middle of the bar or a bar of actions ([priel#59](https://github.com/atoll-os/priel/issues/59)): Files, Calendar and Weather have a rule of their own there, and Web takes it back for the bar with the address. In a `.ui` file the breakpoint that takes the class away comes after the widget that has it ([priel#60](https://github.com/atoll-os/priel/issues/60)); Calls and Software had it the other way round, and the buttons stayed small after the phone was turned. A dialog needs the class itself: Settings' window gives it to every `AdwDialog` open in it, since atoll-os/gnome-control-center#21, and Software's does since atoll-os/gnome-software#6. The printers' dialogs and the mouse test in Settings were windows of their own and are an `AdwDialog` since atoll-os/gnome-control-center#22; the one for global shortcuts stays a window, as another app's window is its parent, and has the class itself. The button with the number of tabs needs one too ([priel#61](https://github.com/atoll-os/priel/issues/61)): Console has it. A button inside of a stack in the bar needs a rule of the app. Loupe, Papers, Text Editor, Calculator and Showtime do not load Priel and have the rule in their patches | small |
| 4 | Four places for the search | Contacts, Maps, Web, Settings | Software and Files may stay | - |
| 9 | Menu at the finger with 32 px rows, a sheet, a selection, or nothing | Web | Priel's `ContextBin`: a sheet when narrow, then Calls, Contacts, Clocks get it at once | medium |
| 6 | Handles, close buttons and titles in four combinations; the close button is round in some and plain in others | `MenuSheet` | Calls' details have a title since atoll-os/calls#21; Maps' place has the handle only since atoll-os/gnome-maps#6 | small |
| 10 | At 150 % text Weather's toast was cut, also "Undo". Fixed in atoll-os/gnome-weather#5 | Calendar | Weather | done, once it is built |
| 11 | A wide button in Clocks, a round-cornered "+" in Calendar. Contacts has the blue one since atoll-os/gnome-contacts#9 | Calendar | Contacts | done, once it is built |
| 15 | Three German words for keyboard shortcuts in wide windows. Calls says "Info zu Anrufe" since atoll-os/calls#17 | most apps | translation of Calculator | small |
| 12 | None known. Software's Installed page was blank with nothing installed; it says so since atoll-os/gnome-software#6 | Weather, Software | - | - |
| - | The same contacts looked different in Calls (36 px pictures, black letters) and Contacts (48 px, grey letters). The same since atoll-os/calls#21; Calls keeps the line with the number, which its search looks at too | Contacts | Calls | done, once it is built |

Next: rule 9 and the shared style for rule 2, both in Priel.

## Ready to build

As of 2026-12-28, the round of packages after Atoll 0.1.39. Nothing waits on a branch any more:

| App | Built from | Version |
| --- | --- | --- |
| Calls | `atoll-51` 6caa7f6e | 51.1-1+b1+atoll14 |
| Contacts | `atoll-51` 69fb47cc | 51.0-1+b1+atoll7 |
| Maps | `atoll-51` 3f8649f7 | 51.2-1+atoll5 |
| Calendar | `atoll-51` 8da06038 | 51.0-1+b1+atoll5 |
| Clocks | `atoll-51` 1e65d6f2 | 51.0-1+atoll11 |
| Files | `atoll-51` fb3c4e14 | 51.0.1-3+atoll6 |
| Weather | `atoll-50` d7e9562e | 50.0-3+atoll5 |
| Console | `atoll-51` 2ece199a | 51.0-2+atoll4 |
| Web | `atoll-51` 88ffe5cf | 51.3-1+atoll7 |
| Camera | `atoll-51` 788f193b | 51.0-2+atoll5 |
| Settings | `atoll-51` 2a215afb | 51.1-2+atoll13 |
| Software | `atoll-51` be5e935f | 51.1-1+next202612262219 |
| Loupe | `patches/loupe/51.2-1+atoll4` | 51.2-1+atoll4 |
| Papers | `patches/papers/51.1-2+atoll3` | 51.1-2+atoll3 |
| Text Editor | `patches/gnome-text-editor/51.0-1+atoll2` | 51.0-1+atoll2 |
| Calculator | `patches/gnome-calculator/51.1-1+atoll2` | 51.1-1+atoll2 |
| Sound Recorder, Showtime | `patches/` | `+atoll1`, new |
| Vocalis | `atoll-1` ab49bec5 | 1.0.0+git20261226-0+atoll1, new |
| Authenticator | patch only: Debian's own source does not build in sid at the moment | - |

`+b1` is sid's rebuild of Calls, Contacts and Calendar (rule in `AGENTS.md`). Calendar, Calls, Clocks,
Console, Contacts, Files, Maps, Settings, Software, Vocalis, Weather and Web need Priel 0.0.9; it has to be in Atoll's archive before them. The top bar (B13) and the strip around the home bar (B7) come with atoll-mobile-shell
`+atoll20`, labels that fit on the keyboard's keys at large text with `+atoll21`, an app that opened while the
screen was locked is in front after the unlock with `+atoll22`, a lock screen
that fits at large text and sideways with `+atoll23`, with `+atoll24` nothing but the user opens the session in the
minute before it locks, and with `+atoll26` (there is no release of `+atoll25`) an alarm can be stopped from its
notification on the lock screen without the PIN, and the window of an alarm or a call takes taps also with a long title
of a song or podcast, or two notifications of one app, on the lock screen.

## How this was looked at

Debian sid container (amd64), GNOME Shell Mobile 51.2.mobile.8-0+atoll18 in Atoll mode with `shell@atoll`, 360x780 at scale 2, German,
invented data. A virtual touchscreen gave taps, swipes and long presses, with the real on-screen keyboard. Sizes are from the
accessibility tree. The first page of each app upright, sideways,
dark, and at 150 % text, the rest upright; every picture was looked at. Not every
page of every app was opened, and how each sheet reacts to the Back gesture was not compared.

Versions: Calls 51.1-1+atoll7, Contacts 51.0-1+atoll2, Calendar 51.0-1+atoll3, Weather 50.0-3+atoll3, Maps 51.2-1+atoll2,
Camera 51.0-2+atoll1, Software 51.1-1+next202612241955, Clocks 51.0-1+atoll8, Files 51.0.1-3+atoll3, Web 51.3-1+atoll4 and
+atoll5, Settings 1:51.1-2+atoll8, Console 51.0-2+atoll1, Loupe 51.2-1+atoll1, Papers 51.1-2+atoll1, Text Editor
51.0-1+atoll1, Calculator 51.1, Showtime 50.1.1-1; GTK 4.24.1+atoll2, libadwaita 1.10.0, Priel 0.0.8.

Not yet tested on a phone. The container cannot show the camera's picture, real calls, vibration, online accounts, or Software's
installed apps. Console ran with Debian's VTE, without Atoll's touch patch, so its scrolling and selecting were not judged.

Pictures, not in git: `/var/tmp/atoll-patterns/boards/`.
