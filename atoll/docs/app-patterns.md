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
3. **Bottom bar**: two to five places as `Adw.ViewSwitcherBar`, icon and text. A bar of actions may be icons alone; each has an
   accessible name. No label is cut at normal text size: use a shorter word.
4. **Search**: where it is the main way through the app, the entry is at the bottom, at the thumb (Contacts, Calls, Maps, Web;
   Software has its tab). Elsewhere it is a button at the top that opens a search bar over the full width, never an entry squeezed
   into the header bar. Leaving it empty closes it. Opening a result closes the keyboard.
5. **Keyboard**: it opens when the person taps an entry or a search button, and not when a page or a sheet opens. Do not
   give an entry the focus on opening (`shell-atoll/oskfocus.js` opens the keys for a field focused after a tap). It
   closes when the entry leaves the screen.
6. **Sheets**: title in the middle, round close button on the right. A handle only where the sheet has several heights.
   Swiping down and Back close it.
7. **Editors**: Cancel on the left and Save on the right of the header bar ("Add" for something new), the right one highlighted
   (`suggested-action`). The same words in every app, and no second way at the bottom. If the title does not fit between them, leave
   the title out. Ask only if something typed would be lost.
8. **Swiping a row**: to the right writes a message (blue), to the left deletes (red, trash can), with undo. A side without an
   action does nothing; it is never a tap. No second delete button in the row of a narrow window (rule 16 for a wide one).
9. **Long press**: the row's menu, as a sheet with 48 px rows. Selecting several starts with a long press only where that is the main
   use (Files); elsewhere there is a "Select" button.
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

Reasons: the thumb reaches the lower half; iOS and Android put main navigation at the bottom, and sheets, too. 44 px is
iOS's size (Android's is 48), and fits GNOME's header bar of 46 px. GNOME's guidelines ask for undo rather than a question, and for
the switcher of a narrow window at the bottom.

## What each app does today

Yes means: follows the rule. "?" means: not seen. The pictures are from 2026-12-24; rows of apps changed since then say what
their forks have now, which may be ahead of the packages.

| App | Main menu | Header buttons | Bottom | Search | Swipe | Delete |
| --- | --- | --- | --- | --- | --- | --- |
| Calls | yes | 34 px | 3 tabs | bottom, on Contacts | both sides | undo |
| Contacts | yes | 34 px | search 34 px, "+" | bottom | both sides | undo |
| Clocks | yes (atoll-os/gnome-clocks#12) | yes | "Add", 4 tabs | in the sheet for a place | left | undo |
| Calendar | yes | yes | Today, New Event | button at the top, full width | none | undo |
| Weather | yes | yes | refresh, dots, places | in the sheet, top | left | undo |
| Maps | yes, at the bottom | 44 to 54 px | search 54 px, actions 44 px | bottom | ? | ? |
| Web | yes, at the bottom (title: atoll-os/epiphany#15) | close 34 px | address, 5 icons; hides on scrolling | bottom | ? | ? |
| Software | yes | 34 px | 4 tabs, one cut | a tab, entry on top | none seen | ? |
| Files | yes, in the sidebar | yes (atoll-os/nautilus#7); the path 34 px | 6 icons | top, replaces the path | none seen | undo |
| Console | yes, at the bottom | 48 px | header bar | button at the bottom, entry on top | - | - |
| Settings | none seen | 34 px | none | top | none seen | ? |
| Camera | popover, 32 px, shortcuts | ? | ? (no camera) | - | - | ? |
| Loupe, Papers | popover, 32 px, shortcuts | 34 px | Loupe 3 groups, 34 px; Papers 48 px | Papers: button at the bottom, entry on top | - | ? |
| Text Editor, Calculator, Showtime | popover, 32 px, shortcuts | 34 px | none | ? | - | ? |

| App | Editor or sheet | Long press | Row height | Empty page |
| --- | --- | --- | --- | --- |
| Calls | details: close button, no title | menu at the finger | 64 | no button |
| Contacts | full page, Cancel and Save on top | menu at the finger | 60 | ? |
| Clocks | sheet, Cancel and Save on top | menu at the finger | alarm 109 | button |
| Calendar | sheet, Cancel and Save on top | same as a tap | 48 | ? |
| Weather | sheet with title and close button | nothing seen | place 61, day 68 | button |
| Maps | handle, no title; a place has both handle and close button | pin and bar | 44 | no button |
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
| B1 | The keyboard stays open after the search is left: Software to another tab or into an app, Contacts from a result to its page. The same without Atoll's extension. Cause, traced in Contacts: `gtk_search_entry_set_key_capture_widget ()` ("just type to search"). GTK's text field then listens on the whole page with its own input context, so text input counts as on wherever the focus is on that page. Without that call the keyboard closes. Software was not traced | GTK, once for all apps: atoll-os/atoll#328 | done, once that is merged and built |
| B2 | The keyboard opens although nobody tapped a field: Contacts after deleting (2 of 2; the toast then lies over the search entry), Weather's places, Calls' Contacts (3 of 3), Settings going back to the list, Web's tab overview. In Contacts the cause is that of B1. Calls and Weather make the same call, but were not tried without it; Settings and Web were not looked at | GTK, as B1 | look again after B1 |
| B3 | Contacts: a swipe to the left opens the contact, as a tap would (3 of 3). Calls did the same towards a side that had no action | Priel: `SwipeBin` does not claim a touch towards a side without an action (`prepare_directions`), so the row takes it for a tap. [priel#49](https://github.com/atoll-os/priel/issues/49) | small |
| B4 | Calculator sideways: the keypad is outside the window. Patch: `patches/gnome-calculator/`, in no build yet | Calculator (Debian's) | done, once it is built |
| B5 | The camera question of the desktop portal is in English on a German system, and stays above all other apps when the app that asked is gone. Seen with Camera and Decoder, both killed by the test | shell or portal | small to medium |
| B6 | Calendar's undo toast covers "New Event" and "Today" | Calendar | done, once it is built |
| B7 | A white strip around the home bar under dark apps in the light style: Console, Loupe, Camera, Showtime. The strip had the color of the system's style; it takes that of the app in atoll-os/gnome-shell-mobile#44 | shell | done, once that is merged and built |
| B8 | Calls: the main menu button has no accessible name. Fixed in atoll-os/calls#17 | Calls | done, once it is built |
| B9 | Not translated: "Close" in Calendar's event sheet. "Search shortcuts", seen in Web, is libadwaita's window for shortcuts, which a narrow window no longer offers | Calendar | small |
| B10 | Files: pulling down with a finger draws a selection rectangle. In atoll-os/nautilus#7 | Files | done, once that is merged and built |
| B11 | A text cursor in the contact's name, sometimes in the event's title | Contacts, Calendar | small |
| B12 | Cut at normal size: "Aktualisier..." (Software), the path in Files. Calendar has "Dez 2026" now | the apps | small |

## Deviations

Matters of taste and habit, sorted the same way. The number of the rule says what should hold for all.

| Rule | What differs | Take it from | Where to change it | Effort |
| --- | --- | --- | --- | --- |
| 1 | Loupe, Papers, Camera, Text Editor, Calculator and Showtime have a popover with narrow rows and shortcuts nobody can press. Maps and Software still have the "Keyboard Shortcuts" entry | Files, Web | Maps, Software: leave the entry out. The others have no Priel (Loupe, Papers and Camera are Rust): larger rows from a libadwaita style | small, medium for the style |
| 2 | Header buttons of 34 px in Calls, Contacts, Software, Settings and the apps without a fork | Clocks, Calendar, Weather, Files | once, in Priel's stylesheet ([priel#50](https://github.com/atoll-os/priel/issues/50)); then the apps drop their own sizes | small |
| 4 | Five places for the search | Contacts, Maps, Web | Settings; Software and Files may stay | medium |
| 9 | Menu at the finger with 32 px rows, a sheet, a selection, or nothing | Web | Priel's `ContextBin`: a sheet when narrow, then Calls, Contacts, Clocks get it at once | medium |
| 6 | Handles, close buttons and titles in four combinations; the close button is round in some and plain in others | `MenuSheet` | Calls' details get a title; Maps' place drops one of the two | small |
| 10 | At 150 % text Weather's toast is cut, also "Undo". Branch `short-toast` of atoll-os/gnome-weather | Calendar | Weather | done, once that is merged and built |
| 11 | "+" of 34 px in Contacts, a wide button in Clocks, a round-cornered one in Calendar | Calendar | Contacts | small |
| 15 | Three German words for keyboard shortcuts in wide windows; "Info zu Calls" where the window says "Anrufe" | most apps | translations of Calculator, Console, Calls | small |
| 12 | Software's Installed page was blank in the container, where nothing is installed | Weather | Software; look at it on a phone first | small |
| - | The same contacts look different in Calls (36 px pictures, black letters, numbers) and Contacts (48 px, grey letters) | Contacts | Calls | small |

Next: rule 9 and the shared style for rule 2, both in Priel.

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
