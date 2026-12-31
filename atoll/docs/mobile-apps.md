# GNOME's apps on a phone: what to fork, and in which order

A decision basis, as of 2026-12-23. It replaces `adaptive-apps.md`. Contacts is the pilot and is worked on
apart from this, so it is not judged here. It is built in 51.0-1+b1+atoll7 (`atoll/contacts`).

**Update 2026-12-24**: every app of the ranking is now built, as a fork or, for the viewers, as a patch. How they
compare side by side, what they still do differently, and the rules for further work are in
[app-patterns.md](app-patterns.md). Where the two differ, that file is newer. The section
[What is still missing](#what-is-still-missing) is new.

## Recommendation

After Contacts:

1. **Calls**. The fork exists, and calling is what the device is for. In +atoll5 a tap on a row did nothing.
2. **Clocks**. The fork exists. With large text the alarm switches leave the window; setting a time is slow.
3. **Calendar**. A new fork, with the largest visible gain: upstream has the month view and the event page as
   open merge requests.

Loupe, Papers and Text Editor are Debian's with small patches (`atoll/patched-packages`), no forks.

| Rank | App | Benefit | Effort | What to do |
| --- | --- | --- | --- | --- |
| 1 | Calls | very high | medium | Built in 51.1-1+b1+atoll14 (`atoll/calls`): row tap, call details, swipes, undo, number pad at the bottom, contacts by letter; not yet tested on a phone |
| 2 | Clocks | high | small, time picker medium | Built in 51.0-1+atoll11 (`atoll/clocks`): large text fits, swipe and undo for delete, time picker in a sheet |
| 3 | Calendar | high | medium | Built in 51.0-1+b1+atoll5 (`atoll/calendar`): agenda, event sheet and editor, time picker, undo, the week sideways |
| 4 | Weather | medium | small | Built in 50.0-3+atoll5 (`atoll/weather`) |
| 5 | Web | high | small, once Priel has the menu | Forked (`atoll/web`): bars that follow the finger, tab swipe, sheets for the menu and a long press, search at the bottom, a swipe closes a tab, pull to refresh, room above the keyboard, downloads in a sheet, a start page in two columns, handles for selected text |
| 6 | Maps | high in a car | large | Built in 51.2-1+atoll5 (`atoll/maps`): a sheet with three heights, search in reach, landscape, menus as sheets, navigation from !651; not yet tested on a phone |
| 7 | Files | medium | large | Built: selection by touch, a bar with the actions, the file chooser, swiping back (`atoll/files`) |
| 8 | Console | medium | medium | Built in 51.0-2+atoll4 (`atoll/console`): scrolling and selecting by touch, the bar at the bottom. The keys come from the shell's keyboard |
| - | Software, Settings | - | - | The forks go on as planned |
| - | Text Editor | - | - | Patched to fit (`patches/gnome-text-editor`). Upstream main has sheets for all of it, but needs GTK 4.25 (GNOME 52) |
| - | Papers | medium | small | Patched: search, page number and zoom at the bottom (`patches/papers`) |
| - | Loupe | medium | small | Patched: the crop page fits, share and trash at the bottom (`patches/loupe`) |
| - | Calculator | - | - | Upright it is good; sideways the keypad is outside the window (seen 2026-12-24) |
| - | Camera | unknown | unknown | Built in 51.0-2+atoll5 (`atoll/snapshot`); the viewfinder has to be judged on a phone |

## How this was looked at

Debian sid container, headless Wayland compositor, one window of 360x780 at scale 2, German, invented data, a mouse
as the pointer. Every picture was looked at. Sizes come from the accessibility tree. "Large text" is text size
1.5 with the window kept at 360 px: what does not fit is cut off. How Atoll's shell treats such a window was not
tested. Merge requests were read and tried with `git merge` against the shipped version; only Calendar's two were
built and run.

Versions: Calls 51.1-1+atoll5, Clocks 51.0-1+atoll5, Settings 51.1-2+atoll5, Software 51.1-1+next202612130119,
Files 51.0.1, Calendar 51.0, Weather 50.0, Calculator 51.1, Web 51.3, Maps 51.2, Camera 51.0, Console 51.0,
Text Editor 51.0, Loupe 51.2, Papers 51.1; GTK 4.24.1, libadwaita 1.10.0.

Pictures, not in git: `/var/tmp/atoll-mobile-apps/doc/` has `calls-clocks.png`, `calendar.png` (today, then !847 and
!825), `popovers.png`, `large-text.png` and `overview.png`. The single pictures are in
`/var/tmp/atoll-mobile-apps/shots/`.

## In every app

- **Small keys**: buttons in header bars are 34x34 px. Atoll wants 44 (see [app-patterns.md](app-patterns.md)).
- **The top edge**: menu, "+" and search sit there, out of the thumb's reach. Web and Files have their bar at the
  bottom.
- **Menus**: popovers with narrow rows and keyboard shortcuts.
- **Dialog titles**: Cancel and Add take the width, the title becomes "Neuer W…".
- **Large text**, right edge of the last button in the bar (the window ends at 360):

| | Clocks | Weather | Maps | Text Editor | Calendar |
| --- | --- | --- | --- | --- | --- |
| German | 445 | 497 to 510 | 437 | 424 | 360, no margin |
| English | 445 | 347 | 377 | 352 | 449 |

  In Calls the bar fits, but the number pad is pushed to the right and cut.

## App by app

"Phones" is what iOS and Android do better. Priel's widgets are named where one fits.

### Calls (C, Atoll's fork)

As it was in 51.1-1+atoll5; +atoll6 changes the history, the number pad and the call window. Contact rows are as before.

- History and contact rows are not activatable (`src/ui/call-record-row.ui:4`, `src/ui/contacts-row.ui:4`). Only the
  34x34 icon at the right calls.
- No call details. Times are tiny, dates are in English order ("Dez 21").
- The number pad hangs in the upper part with free space below it. Its hint is cut ("Eine Nummer einge…").
- Contacts: 91 px per row, no letters, no favorites on top, a search entry without a hint.
- **Phones**: tap calls or opens the contact, details list every call with that number, the pad is at the thumb.
- **Priel**: `SwipeBin` (message, delete; no call before atoll-os/priel#27), `ContextBin`, `PinnedHeader` for letters,
  as in the Contacts fork.
- **Upstream**: !508 (call details) is a draft from 2022; nothing to take. The call window and the
  main window are done in the fork (atoll-os/calls#6, #7 and #9), and so is the contacts page (#14).

### Clocks (Vala, Atoll's fork)

- Deleting an alarm is a 34x34 key beside the switch, and it deletes at once. !346 (undo) is open upstream.
- The time is set with spin buttons (`data/ui/alarm-setup-dialog.ui:60`, `data/ui/timer-setup.ui:198`).
- Large text: the switches are cut off, and the Timer tab is outside the window.
- **Phones**: a wheel or a dial for the time, swipe to delete, large quick timers.
- **Priel**: `SwipeBin` with undo; the time picker is missing.
- **Upstream**: !382 (new timer) has 7 conflicts with 51.0. Leave it.

### Calendar (C)

- Below 700 sp the week and month views are hidden; the agenda with a small month is what is left.
- An event opens as a bubble over the month.
- The new event is a sheet, good, but its times are small fields in a popover.
- **Phones**: a month with the events in it, an event as a page, a swipe between months.
- **Priel**: `ViewPager` for the months; the time picker is missing.
- **Upstream**: !847 (draft, adaptive month view) merges into 51.0 without a conflict. Built and run: the month fits
  360 px, but event names are cut to about six letters. !825 (event page) is active and has 9 conflicts with 51.0;
  its own branch was built and run, and the page is what a phone needs. The two conflict with each other in the
  month view.

### Weather (GJS, TypeScript)

- 361 px wide already at normal text size. The places popover (`data/places-popover.ui:8`) fills the window.
- Little data: no rain amount, no wind. Refreshing is a button at the top.
- **Phones**: one page to scroll, rain and wind in it, places as pages to swipe, pull to refresh.
- **Priel**: `RefreshView`, `ViewPager`; the popover that becomes a sheet is missing.
- **Upstream**: nothing but translations since 50.0. !217 (charts, rain) and !224 (wind, humidity) each merge into
  50.0 without a conflict. A look at their code later: !217 makes its amounts of rain from the names of the icons,
  not from data.
- **Since then**: the fork [atoll-os/gnome-weather](https://github.com/atoll-os/gnome-weather) has all of this
  (`atoll/weather` builds it). It takes !224 and reads the rain from met.no's own answer. Its pages are an
  `Adw.Carousel`; from Priel it uses `AdaptivePane` for the places, `RefreshView` and `SwipeBin`.

### Web (C)

- Address bar and keys are at the bottom, the tab overview is good.
- The main menu is wider than the window, its shortcuts are cut. In Bookmarks the title lies over the header.
- **Phones**: a menu as a sheet with the most used actions as large keys, pull to refresh.
- **Priel**: `RefreshView`; the menu as a sheet is missing.
- **Upstream**: !2115 and !2266 (draft) add sidebars and do not solve this.

### Maps (GJS)

- As it is in 51.2; the fork changes it. A place opens as a sheet that dims the map and has no half height. Search is
  at the top.
- **Phones**: the map stays usable above the sheet, spoken navigation.
- **Priel**: the menus. Sheet heights are P105 there, and wait for libadwaita; the fork has a sheet of its own until
  then (atoll-os/priel#29).
- **Upstream**: !651 (turn by turn, speech) was active in December 2026 and has 1 conflict with 51.2. It is what Maps
  lacks beside VibeOS's Navi. The fork has it, with GraphHopper instead of Valhalla.

### Files (C)

- Grid, bottom bar, sidebar and properties are good.
- A long press opens a menu of 10 entries; there is no way to start selecting by touch. The path is cut to
  "Per… ner".
- **Phones**: long press selects, then a bar with the actions at the bottom.
- **Priel**: `SelectionGesture`, `SelectionCheck`; the menu as a sheet is missing.
- **Upstream**: main needs libadwaita 1.11; a narrow view is in the works in a branch.

### Console, Software, Settings

- **Console** (C): corrected on 2026-12-23. The first look had no on-screen keyboard and missed that GNOME Shell's shows a
  row with Tab, Ctrl, Alt and arrows in every terminal, so Console needs no row of its own. Esc was missing there, and Ctrl
  with an arrow was sent as the arrow alone; both are fixed in the shell (atoll-os/gnome-shell-mobile#26). What a finger could not do is
  scroll, open the menu or select: VTE took every touch for itself (`patches/vte2.91`). The rest is in `atoll-os/console`.
- **Software** (C, Atoll's next build): good. Corrected on 2026-12-24: the first look said that screenshots do not open
  large. They do, in a viewer of its own with swiping and zooming, so `MediaViewer` is not needed; its buttons were cut
  off sideways. That, the tall translation banner, the search out of reach and text that was cut off are fixed in the fork
  ([gnome-software#2](https://github.com/atoll-os/gnome-software/pull/2)), and
  [gnome-software#3](https://github.com/atoll-os/gnome-software/pull/3) makes the menu a sheet and lets Updates be pulled
  down. !1952 upstream is an old draft.
- **Settings** (C, Atoll's fork): good. The main list is long; its search is below it since
  [gnome-control-center#20](https://github.com/atoll-os/gnome-control-center/pull/20).

### Text Editor, Calculator, Papers, Loupe

- **Text Editor** (C): the Open popover is cut on the right, the menu has 14 entries, a sheet since +atoll2. Solved upstream, see above;
  until then a small patch makes it fit.
- **Calculator** (Vala): very good. With large text one key label was cut, until +atoll2.
- **Papers** (Rust, C): good. The zoom keys cover text, the menu has 14 entries. The patch moves the keys, the
  search and the page number into a bar at the bottom; the menus are sheets since +atoll3.
- **Loupe** (Rust): good, but for the crop page, which the patch mends. Its menu fits.
- Neither uses Priel: it has no Rust bindings, as the Camera app found too, and a bar at the bottom needs none.

### What opens a file

Asked of GLib on 2026-12-24 with the desktop files of that day's phone image and of the packages `image/desktop.sh` installs:

| File | Phone, before | Computer, before | Now |
| --- | --- | --- | --- |
| Picture (JPEG, HEIC, SVG) | Loupe | Loupe | Loupe |
| PDF | Papers | Papers | Papers |
| Video | VibeOS's Video Player | Showtime | Showtime |
| Sound | VibeOS's Video Player | nothing | Gapless |
| Text | nothing (`vim.desktop` without a `vim`) | Text Editor | Text Editor |
| Office (.odt, .docx) | Files, as an archive | Files, as an archive | the same |

`atoll-apps` recommends them (state `viewer` in `atoll/session/apps`), and `atoll/tests/viewers.sh` checks it.

- **Decibels** is not in Debian. **Amberol** needs 448 px with large text, and sideways its buttons are below the window.
  **Gapless** fits upright at both text sizes; sideways its player's buttons are below the window too, the button in the
  list is not.
- **Codecs**: Showtime plays H.264, H.265 in 8 bits, VP8, VP9 and AV1 with what it and Camera depend on. 10-bit H.265
  (HDR videos of other phones) and old .3gp need `gstreamer1.0-libav`, 75 MB installed.
- **Start and memory**, on a computer (amd64, software rendering, 360x780; median of five starts, PSS): Papers 0.6 s and
  240 MB, Text Editor 0.6 s and 200 MB, Gapless 0.7 s and 230 MB, Loupe 0.9 s and 345 MB with 12 megapixels, Showtime
  1.4 s and 510 MB with 1080p. Not yet measured on a phone.

## Building blocks for Priel

| Block | Needed by | State |
| --- | --- | --- |
| Swipe a row, with undo | Calls, Clocks | exists: `SwipeBin` |
| Long-press menu | Calls | exists: `ContextBin` |
| Selection by touch | Files | exists: `SelectionGesture`, `SelectionCheck` |
| Pull to refresh | Weather, Web | exists: `RefreshView` |
| Pages to swipe | Calendar, Weather | exists: `ViewPager` |
| Large pictures | none so far (Software has its own) | exists: `MediaViewer` |
| Letters that stay | Calls | exists: `PinnedHeader` |
| Menu as a sheet | Web, Files, Papers, Software | exists since 0.0.7: `MenuSheet` |
| Popover that becomes a sheet | Weather, Calendar | closed: [priel#21](https://github.com/atoll-os/priel/issues/21) |
| Time picker | Clocks, Calendar | exists: `TimePicker`, [priel#22](https://github.com/atoll-os/priel/issues/22) |
| Vala bindings | Clocks, Calculator, Contacts | closed: [priel#23](https://github.com/atoll-os/priel/issues/23) |

Open: a sheet with several heights beside usable content, [priel#29](https://github.com/atoll-os/priel/issues/29).

## What is still missing

Everyday apps of a main phone that Atoll does not have, or has only from VibeOS. Looked at on 2026-12-24 in the
container of [app-patterns.md](app-patterns.md). "Fits" is the first page at 360 px, at normal and at 150 % text, in German.
"Download" is what `apt` would fetch on top of Atoll's apps, without recommended packages.

| For | Candidate in Debian sid | Licence | Download | Fits 360 px |
| --- | --- | --- | --- | --- |
| Codes for two-step sign-in | gnome-authenticator 4.6.2 | GPL-3 | 4.8 MB | the list, yes; in "+" at 150 % "Add" is cut off. Patch: `patches/gnome-authenticator/`, not built: Debian's source fails to build in sid |
| Voice memos | gnome-sound-recorder 43~beta | LGPL-2+ | 0.1 MB | yes, both. Not needed: Atoll has its successor [Vocalis](#vocalis-the-sound-recorder), which Debian does not. Patches: `patches/gnome-sound-recorder/` |
| Notes | iotas 2026.10 | GPL-3+ | 99 MB | yes, and the editor has its keys above the keyboard; at 150 % the menu and close buttons are outside the window |
| Passwords (KeePass) | secrets 13.0.1 | GPL-3 | 5.7 MB | yes, both |
| To-do lists | errands 46.2.10 | MIT (Expat) | 4.4 MB | yes, both |
| Translator | dialect 2.6.1 | GPL-3+ | 1.9 MB | yes; at 150 % the close button and the second language are cut |
| QR codes | gnome-decoder 0.10.0 | GPL-3+ | 1.8 MB | yes, both; one label is cut at 150 % |
| SMS | chatty 0.9.0~rc1 | GPL-3+ | 0.7 MB | yes, both. Not needed: [Curlew](https://github.com/JumpLink/curlew) is Atoll's default ([below](#texts-curlew-or-the-app-you-choose)); Chatty can be chosen instead |
| Compass | none found | - | - | Atoll has its own ([below](#compass-an-app-of-atolls-own)) |
| Mail | geary 51.0 | LGPL-2.1+ | 3.5 MB | only its account window was seen: just 360 px wide, in an older look. [Curlew](https://github.com/JumpLink/curlew), which is for messages already, does mail too. [Hylki](#email-hylki) is the default |
| Wallet (tickets, cards) | none found | - | - | - |
| Alarm widgets | none found | - | - | - |

Numberstation (codes, LGPL-3) opened at 360 px too, in an older look. Podcasts, Foliate (books) and Planify (to-do) are in sid and
were not tried. Only first pages and one step further were seen: no code was scanned, no microphone was used, nothing was synchronised.

The three most worthwhile, in this order:

1. **Authenticator**: sign-in codes are one of the things that keep people on their old phone, and one small patch
   makes it fit. An account typed in by hand gave the right code. Scanning needs the camera, so try that on a phone.
2. **Sound Recorder**: done, with [Vocalis](#vocalis-the-sound-recorder).
3. **Iotas**: notes are used daily, and these synchronise with Nextcloud. Third because it takes 234 MB installed and
   the large-text overflow has to be fixed first.

Mail matters more than all three. It is left out of the order because Hylki does it.

## Names: the chosen app has the name of its job

The app chosen for a job is shown under the job's name in the shell: the app grid, the dash, the search, the overview,
notifications (`atoll/shell-atoll/defaultnames.js`). Curlew is "Messenger" while it is the app for texts.

| Default app for | Name | German |
| --- | --- | --- |
| `x-scheme-handler/tel` | Phone | Telefon |
| `x-scheme-handler/sms` | Messenger | Messenger |
| `x-scheme-handler/http` | Web, GNOME's | Web |
| `x-scheme-handler/mailto` | Mail | E-Mail |
| `text/calendar` | Calendar, GNOME's | Kalender |
| `text/vcard` | Contacts, GNOME's | Kontakte |
| `x-scheme-handler/geo` | Maps, GNOME's | Karten |
| `video/x-ogm+ogg` | Video | Video |
| `audio/x-vorbis+ogg` | Music | Musik |
| `image/jpeg` | Pictures | Bilder |
| `application/pdf` | Documents | Dokumente |

- An app with several jobs has the name of the first one in this table. The search finds it by the others too.
- "GNOME's": GNOME's own app keeps its name, and another app that is chosen gets that name in every language. GNOME's is
  then "GNOME Web", so that there are no two "Web". The other names need a translation in `atoll/po`; without one the
  app keeps its own name.
- Only the shell shows the names. No desktop entry is written, so Settings, Open With and Software show each app's own.
- An entry of your own in `~/.local/share/applications` that renames an installed app wins.
- A new job is a line in `ROLES`, once it has a default app. A recorder, a compass and an authenticator have none yet.

## Compass: an app of Atoll's own

No maintained GTK 4 and libadwaita compass turned up in GNOME Circle, GNOME's World group, Flathub, postmarketOS or Phosh
(December 2026), so there was nothing to fork. [Compass](https://github.com/atoll-os/compass) (GPL-3.0-or-later) is new,
in GJS and TypeScript, and takes the place of VibeOS's (`vibeos-compass`) on new images. `atoll-apps` depends on it;
[`atoll/compass`](../compass/README.md) builds the package.

- The heading comes from `net.hadess.SensorProxy.Compass`: degrees clockwise from **magnetic** north to the phone's **own
  top edge**, however the screen is turned. The app takes the turn of the screen off, as Mutter reports it. The number
  holds for a phone lying flat.
- True north adds the declination of the World Magnetic Model 2025 for the phone's rough place, without a network. The
  model ends with 2029.
- The sensor is claimed only while the window is seen. GeoClue is asked only for true north or when you ask for the
  position, and the position is not stored.

How far the sensor trusts its heading comes from `CompassAccuracy`, which iio-sensor-proxy has only with a patch: at 0 Compass
shows no direction but how to calibrate, at 1 that it is imprecise. Without the property the hint goes by how much the heading
jumps. A heading counts only once the service has answered the claim: before that it is an old one. Tested with a stand-in for
the sensor service. Not yet tested on a phone.

## Vocalis: the sound recorder

[Vocalis](https://github.com/atoll-os/vocalis) (GPL-2.0-or-later) is GNOME's successor of Sound Recorder. Atoll's fork takes
the place of VibeOS's Dictate (`vibeos-dictate`) on new images, `atoll-apps` depends on it, and
[`atoll/vocalis`](../vocalis/README.md) builds the package. It does not write down what is said: the keyboard hears
(`atoll-speech`).

- Upstream's 1.0.0 needs a window 480 px high, so a phone held sideways had no pause and no stop, and killed after 7 s it
  left 0 bytes. The fork fits, and keeps what was recorded.
- A call of GNOME Calls pauses the recording, and only a person lets it go on. Call routing does not take a recording for a
  call: it has the role `production`, and records alone.
- It asks the session not to suspend while it records or plays. While the window is not in front, a notification says that the
  microphone is on.
- `gnome-sound-recorder` can stay installed beside it. Neither shows the recordings of the other.

Tested in a container with a tone as the microphone, and with a finger in Atoll's shell. Not yet tested on a phone.

## Email: Hylki

[Hylki](https://github.com/hyprlab/hylki) is an email client for GNOME with a layout for phones since its 2.0 (December 2026).
`atoll/hylki` builds its release with a short patch series, as upstream's own package does not let you send a message
from a phone in German: "New Message" shows nothing, and "Send" is past the edge of the screen. Since 2.4.0-1+atoll1 the
series is for the other views too (settings, previews, a message file, the first-run window on its side), and for a finger: a
tap opens an attachment, and "Select" in the menu of a held message selects several. `atoll-apps`
recommends it since 0.1.46, new images have it, and `mailto:` links and message files open in it where nothing else was
chosen (the role `mail` in `atoll/session/apps`). It can be removed alone. Curlew stays the app for texts.

Seen in a container at 360x780, with an invented account on a local server; Atoll's build not yet on a phone:

- Written upright with the on-screen keyboard, and sent; answered; saved as a draft.
- New mail is announced within 3 s while the app is open or in the background; the lock screen names the sender only.
- 500 MB open. In the background, which Atoll's build has on, 350 MB: it is the price of being told of new mail.
- Without upstream's apt source it asks no server but those of the accounts. Pictures from the net wait for "Load".

Still to measure on a phone: the battery over a night with the app in the background, and whether
mail comes in after a real suspend. Nothing in Hylki wakes a sleeping phone.

## Texts: Curlew, or the app you choose

Atoll's default for texts is Curlew ([#135](https://github.com/atoll-os/atoll/issues/135)); `atoll-apps` recommends it, so
it can be removed alone. It does **not** do MMS or texts to a group: a picture message stays on the modem and nothing
says so. Older texts stay in VibeOS's Messages, which stays shown on a phone that has it; new images come without it.
Removing `vibeos-messaging` leaves its texts in `~/.local/share/vibeos-messaging`.

Which app it is, is freedesktop's default app for `x-scheme-handler/sms` (`mimeapps.list`), chosen in Settings under
Default Apps, "SMS", or with `gio mime x-scheme-handler/sms APP.desktop`. Contacts and Phone open `sms:` links and know
no app by name. All these apps reach the modem through ModemManager.

**No standard says who takes a text off the modem.** ModemManager shows every text to every client, and VibeOS's
Messages, Curlew and Chatty each delete it once they have it, so only one may read. Atoll lets that follow the choice:

| Chosen for `sms:` | VibeOS's SMS service | Curlew's SMS setting |
| --- | --- | --- |
| Curlew | skipped (`session/messaging-sms.conf`) | turned on, its daemon enabled |
| VibeOS's Messages | runs | turned off, the daemon goes on for its other accounts |
| another app, such as Chatty | skipped | turned off; the app receives by its own means |

`atoll-sms-app` does this at the login and when `mimeapps.list` changes, so a change in Settings needs no new login. It
acts once per choice: SMS that you turn off in Curlew yourself stays off, and then no app receives until you turn it on or
choose another. An app Atoll does not bring cannot be kept from the modem: Chatty reads it whenever it runs, chosen or
not. Use it as the app for texts, or remove it.

## What the container cannot show

- **Camera**: no camera, so only the waiting page. The viewfinder, the shutter and the settings are not judged.
- **Fingers**: long press, swipes and flings, and the on-screen keyboard over an app.
- **Calls**: real calls; the call window was seen with the dummy provider, while dialing.
- **Settings**: ringtone and alarm volumes (no feedbackd), real networks (a mock NetworkManager). The dialog for a
  hidden network did not open there; look at it on a phone.
- **Software**: installed apps and updates, because the container has none.
- **Web**: pages stayed blank in most pictures, so page content is not judged.
- **Maps, Weather**: the own location.

## What the apps declare

Read from the AppStream metainfo on 2026-12-15, Loupe, Papers and Text Editor on 2026-12-23. Every app here declares
360 px as its smallest width, and touch support except Settings, which lists none. That is a claim, not a
measurement: see large text above.

- **Files** writes `<display_length>360</display_length>` without `compare="ge"`, which AppStream reads as "exactly
  360". Probably unintended upstream.
- **Initial Setup** (Atoll's fork) has no metainfo and no breakpoint at 51.1. It was not part of this round; look at
  each of its pages on a phone.
- **Messaging** has no GNOME app in `atoll/session/apps`.

Update this file when an app of the ranking is done, or when upstream releases one of the merge requests above.
