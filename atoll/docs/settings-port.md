# VibeOS Settings: what to port to GNOME Settings

VibeOS Settings (`apps/settings` in VibeOS's tree) is replaced by the GNOME Settings fork
(`atoll-os/gnome-control-center`, branch `atoll-51`, upstream 51.1 plus the patches in its
`PATCHES.md`). This document lists every panel and setting VibeOS Settings has, where it stores or
applies it, whether upstream GNOME Settings 51 already has it, whether Atoll has the backend, the
licence, and a proposed priority and effort. The first ports and their patch branch names are at
the end.

Read for this document: every `ns-*.c` under `apps/settings/src`, the schemas they read, and the
GNOME 51 fork's panels. Priority is a proposal; the owner decides. Storage names are as the code
writes them.

## Licence

- The content this document describes is the content of Atoll's tree (VibeOS at `6f1972ca`): MIT
  (`debian/copyright`: Expat for `Files: *`), plus the per-file exceptions below.
- VibeOS today is GPL-3.0-or-later (since commit `8425676d`, 2026-12-20; PolyForm Noncommercial
  1.0.0 from 2026-12-10 until then). A port may copy from `8425676d` or later under the GPL, and
  says in the commit which revision it took ([resync plan](plans/vibeos-resync.md#licences)).
- Per-file exceptions, marked by their own `SPDX-License-Identifier: GPL-3.0-or-later` header:
  `ns-dots.*`, `ns-fingerprint.*`, `ns-fpauth.*`, `ns-fpmodel.*`, `ns-fprint.*`, `ns-lockstep.*`,
  `ns-pattern.*`, `ns-touches.*`, `vibeos-set-own-password.c`, `vibeos-ssh.c`. Merging GPL-3.0+
  code into the fork makes the fork GPL-3.0-or-later. Atoll already carries copies of two of them
  (`atoll-password`: `atoll-set-own-password`, `atoll-keyring-rekey`).
- `ns-accounts-net.c` says it was written again from GNOME Online Accounts' sources (GPL-2.0-or-later);
  `debian/copyright` lists it as Expat. Check before reusing that file; otherwise treat it as
  ideas only.
- Third-party audio (ringtones under `sounds/`, `key-tap.oga`) is Apache-2.0 or CC0 per
  `debian/copyright`; reusable.

## What the code says, panel by panel

Legend: GNOME 51 = upstream gnome-control-center 51.1 as read at `/var/tmp/gcc-51`. Atoll backend:
`yes` when the consumer and the key both exist on an Atoll image today (Debian services, the
feedbackd base package, shell@atoll importing VibeOS's extension modules), `no` when the consumer
does not exist on Atoll, `unknown` when this document did not decide it.

### Network and Internet

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Wi-Fi power | Turns Wi-Fi on and off | NetworkManager (nm-client wifi enable) | has | yes | MIT | skip | – |
| Wi-Fi network list, connect | Connects to open/PSK networks | NetworkManager | has | yes | MIT | skip | – |
| Saved networks, forget, auto reconnect | Manages saved networks per connection | NM connection settings (autoconnect) | has | yes | MIT | skip | – |
| Add network | Hidden networks, WPA3 Personal, WPA/WPA2 Enterprise (EAP, CA certificates) | NM connection | has | yes | MIT | skip | – |
| Per-network details | Shows IP, router, IPv6, signal, frequency, security, MAC | NM device/AP properties (info only) | has | yes | MIT | skip | – |
| Hotspot SSID, password, band | Shares mobile data over Wi-Fi; band picker: automatic, 2.4 GHz, 5 GHz; lists connected clients | NM connection (wireless band property); clients from NM AP list | hotspot without band or clients | yes | MIT | band done (`hotspot-band`); clients high | S |
| Mobile data | Turns the modem's data on and off | NM wwan enabled | has | yes | MIT | skip | – |
| Ask for the SIM PIN | Asks for the SIM PIN at startup | gsettings `org.gnome.settings-daemon.plugins.wwan` `unlock-sim` | has (wwan SIM lock) | yes | MIT | skip | – |
| Access point names (APN) | Lists carrier and user APNs, activates one | NM gsm connections | has (wwan APN dialog) | yes | MIT | skip | – |
| Network mode | Picks allowed/preferred generations (2G…5G); the modem keeps it over restarts | ModemManager `Modem.SetCurrentModes` | has (wwan network mode) | yes | MIT | skip | – |
| SIM and network info | SIM inserted, operator, generation and signal, phone number, modem model | ModemManager properties (info only) | partly | yes | MIT | skip | – |
| Import VPN file | Imports WireGuard `.conf`, OpenVPN `.ovpn` | NM `AddConnection` from file | has | yes | MIT | skip | – |
| Proxy | Off, PAC URL, manual HTTP(S) host/port | gsettings `org.gnome.system.proxy.*` | has | yes | MIT | skip | – |
| Wired/USB ethernet details | DHCP or static IP, prefix, gateway, DNS | NM connection (ipv4/ipv6 methods) | has | yes | MIT | skip | – |
| Printers | Add by address, set default, test page, remove | CUPS via `org.opensuse.CupsPkHelper.Mechanism` | has | yes | MIT | skip | – |
| SSH on/off + per-link rows | Starts or stops sshd; shows the `user@address` per link (Wi-Fi, USB, LAN) | pkexec helper `vibeos-ssh` → systemd `EnableUnitFiles` for sshd units; addresses from NM | has on/off (System → Secure Shell), no address rows | yes (helper is Atoll's pattern: `atoll-password` already copies such helpers) | helper GPL-3.0+, UI MIT | medium (address rows) | S |

### Connected devices

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bluetooth power, pairing | BlueZ agent with the six pairing flows (PIN, code compare, consent) | BlueZ D-Bus (`Adapter1`, `Device1`, `AgentManager1`), agent at `vibeos.BluetoothAgent` | has | yes | MIT | skip | – |
| Per-device connect, rename, unpair | Connects, sets alias, removes | BlueZ `Device1` properties/methods | has | yes | MIT | skip | – |
| Device name | Names the device for other devices | `org.freedesktop.hostname1` `PrettyHostname` | has | yes | MIT | skip | – |
| Sharing visibility | The device is visible only while the Bluetooth page is open | BlueZ discoverable, page-scoped | no | yes | MIT | low | S |

### Sound and vibration

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Media volume, output device, microphone | Sets stream and device volumes | libpulse (PipeWire's pulse server) | has | yes | MIT | skip | – |
| Louder than 100 % | Extends the media slider to 150 % | gsettings `org.gnome.desktop.sound` `allow-volume-above-100-percent` | has | yes | MIT | skip | – |
| Sound mode | Sound / Vibrate / Mute, globally | gsettings `org.sigxcpu.feedbackd` `profile` (`full`/`quiet`/`silent`) | no | yes (feedbackd is in the base image list) | MIT | done (`sound-mode`) | M |
| Vibration intensity | Sets how hard the motor drives ticks and calls | feedbackd `max-haptic-strength`; motor detected via input device force feedback (`ns-motor.c`) | no | yes | MIT | done (`haptic-strength`) | S |
| Vibrate while ringing | Calls vibrate as well as ring in Sound mode | gsettings `vibeos.Dialer` `vibrate-when-ringing` | no | unknown — consumer is VibeOS's dialer | MIT | medium | S |
| Ring volume, alarm volume | Separate volume scales for calls and alarms | gsettings `vibeos.Dialer` `ring-volume`, `vibeos.Clock` `alarm-volume` | no | yes: WirePlumber's sinks for the two roles (`input.loopback.sink.role.*`), not the VibeOS keys | MIT | done (`role-volumes`) | M |
| Ringtones and alarm sound | Picks ringtone, notification sound, alarm sound with previews | `vibeos.Dialer` `ringtone`, `vibeos.Shell` `notification-sound`, `vibeos.Clock` `default-alarm-ringtone`; files from `sounds/` (Apache-2.0) | alert sound only | unknown — same consumers | MIT (lists Apache-2.0 audio) | medium | M |
| Dial pad tones | Touch tones while dialing | `vibeos.Dialer` `dtmf-tone-when-dialing` | no | unknown | MIT | medium | S |
| Screen locking sound | Sound at lock and unlock | `vibeos.Shell` `lockscreen-sounds`; played by VibeOS's extension (`locksound.js`) | no | yes: `org.gnome.shell.extensions.atoll` `lock-sounds`, `shell-atoll/locksound.js` | MIT | done (`system-sounds`) | S |
| Charging sounds | The charger's plug and unplug sounds | `vibeos.Shell` `charging-sounds` (since `585f48f2`); VibeOS's extension (`chargesound.js`) | no | yes: `org.gnome.shell.extensions.atoll` `charging-sounds`, `shell-atoll/chargesound.js` | GPL-2.0-or-later (the part) | done (`system-sounds`) | S |
| Keyboard sounds, volume change sound | Typing clicks, volume ticks | `vibeos.Shell` `keyboard-sounds`, `volume-change-sound`; unset value means: on without a motor, off with one | no | no — same module | MIT | low | S |

### Display

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Brightness | Backlight scale | Mutter `org.gnome.Mutter.DisplayConfig` backlight property | has | yes | MIT | skip | – |
| Adaptive brightness | Auto brightness from the light sensor | gsettings `org.gnome.settings-daemon.plugins.power` `ambient-enabled` | has | yes | MIT | skip | – |
| Dark theme | Light or dark style | gsettings `org.gnome.desktop.interface` `color-scheme` | has | yes | MIT | skip | – |
| Screen timeout | 15 s … 30 min, never | gsettings `org.gnome.desktop.session` `idle-delay` | has (1 to 15 min, never; no 15 or 30 s) | yes | MIT | done (`short-blank`, on a handset) | – |
| Always On Display | Time, battery and notification icons on a black screen while off; update interval 5/15 min | gsettings `vibeos.Shell` `aod`, `aod-interval`; drawn by the extension's `aod.js` | no | no — aod.js is not imported by shell@atoll; OLED-only (`ns_panel_is_oled()`) | MIT | high | L |
| Auto-rotate screen | Turns the screen with the device | gsettings `org.gnome.settings-daemon.plugins.touch` `orientation-lock` (inverted) | has (Displays, where the device has the sensor) | yes | MIT | skip | S |
| Tap to wake | Wakes the screen with a double tap | `vibeos.Shell` `double-tap-wake`; read by the extension's power/wakeup module | no | no: nothing in shell@atoll reads the key | MIT | waits for a reader (fork PR #2) | S |
| Night light | Amber tint; schedule none/sunset/custom; start, end, intensity | gsettings `org.gnome.settings-daemon.plugins.color` `night-light-*` | has | yes | MIT | skip | – |
| Display size | Android-style size steps over the panel's scale | gsettings `vibeos.Interface` `display-size` (native mm + step), applied as a mutter scale change (VibeOS's `displaychange.js` asks mutter; Atoll dropped it) | partly (fractional scale rows) | no — `vibeos.Interface` is a VibeOS schema; the consumer is the extension module | MIT | medium | M |
| Font size | Steps 0.85–2.0 | gsettings `org.gnome.desktop.interface` `text-scaling-factor` | has (universal-access text size) | yes | MIT | skip | – |
| Bold text | Bold font weight everywhere | `vibeos.Interface` `bold-text`; applied by the consumer that sets the font | no | unknown — the consumer that applies it on Atoll is not decided | MIT | medium | S |
| Multi-display (Join/Mirror, main display, resolution, refresh rate) | USB-C TV or second screen layout | Mutter `ApplyMonitorsConfig` | has | yes | MIT | skip | – |

### Home screen and wallpaper

All home-screen rows depend on `vibeos-launcher` (its schema and its launcher), which the Atoll
session does not run: GNOME Mobile has its own app grid. Unless a consumer appears in GNOME Mobile,
these are ideas only on Atoll. The gsettings keys are listed anyway so the owner can decide.

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Home screen grid | Columns and rows of the launcher grid | `vibeos.Shell` `desktop-grid-columns`, `desktop-grid-rows` | no | no (vibeos-launcher) | MIT | skip | – |
| Home screen icon size, drawer icon size | Icon scale steps 0.8–1.1 | `vibeos.Shell` `desktop-icon-scale`, `drawer-icon-scale` | no | no | MIT | skip | – |
| App names | Labels under home icons | `vibeos.Shell` `desktop-hide-app-labels` (inverted) | no | no | MIT | skip | – |
| App drawer grid, search bar | Drawer columns 4/5; search bar in the drawer | `vibeos.Shell` `drawer-grid-columns`, `search-drawer-enabled` | no | no | MIT | skip | – |
| Icon pack, icon shape, wrap unthemed, shape legacy | Third-party icon packs and shapes | `vibeos.Shell` `icon-pack`, `icon-shape`, `icon-wrap-unthemed`, `icon-shape-legacy`; packs in `/usr/share/.../iconpacks` and user data dir | no | no | MIT (icon packs Apache-2.0 parts) | skip | – |
| Parallax wallpaper | Picks a parallax set (layers move with tilt) or a still picture | sets with `parallax.json` in `/usr/share/vibeos-launcher/parallax` and `~/.local/share/vibeos-launcher/parallax`; applied via `org.gnome.desktop.background` `picture-uri(-dark)`; drawn by the launcher | no | no (launcher draws it) | MIT | skip | – |
| Wallpapers picker, accent color, font | Picture from the gallery; accent presets; system font | `org.gnome.desktop.background` `picture-uri(-dark)`; `vibeos.Theme` `source`/`seed` + `org.gnome.desktop.interface` `accent-color`; `vibeos.Interface` `font` + `font-name` | wallpapers and accent have | partly | MIT | skip (accent, wallpaper) / medium (font picker) | S |

### Battery

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Battery usage chart | Charge and charging windows since the last full charge | UPower device history (`org.freedesktop.UPower.Device`) | partly (charge graph, no charging windows) | yes | MIT | low | S |
| Battery information | Technology, health, temperature, voltage, design and maximum capacity | UPower device properties (info only) | partly (charge limit only) | yes | MIT | medium | S |
| Automatic suspend | Suspend after inactivity, on battery and plugged in | gsettings `org.gnome.settings-daemon.plugins.power` `sleep-inactive-battery/-ac -type/-timeout` | has | yes | MIT | skip | – |
| Dim the screen | Dims before blank | gsd `idle-dim` | has | yes | MIT | skip | – |
| Power saving on low battery | Switches the power profile automatically | gsd `power-saver-profile-on-low-battery` | has | yes | MIT | skip | – |

### System

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Language and formats | Picks the user's language and region | AccountsService `SetLanguage`; `org.gnome.system.locale` `region`; locales read with localectl | has | yes | MIT | skip | – |
| Restart after a language change | Restarts the session so open apps change language | `org.freedesktop.login1` `Reboot`/`PowerOff` row | no | yes | MIT | medium | S |
| Keyboard layouts | Adds and removes XKB layouts | gsettings `org.gnome.desktop.input-sources` `sources` | has | yes | MIT | skip | – |
| On-screen keyboard choice | VibeOS keyboard or GNOME keyboard | `vibeos.Shell` `keyboard` | no | unknown — keyboard shell module is imported by shell@atoll | MIT | medium | M |
| Text correction | Auto-correction, correction suggestions, next-word suggestions | `vibeos.Shell` `keyboard-autocorrect`, `keyboard-suggestions`, `keyboard-next-word` | no | partly: `org.gnome.shell.extensions.atoll` `word-suggestions`, `autocorrect`, `double-space-period`; the rest unknown | MIT | suggestions done (`keyboard-settings`); rest medium | S |
| Terminal keys | Esc, Tab, Ctrl, Alt, arrows above the OSK | `vibeos.Shell` `keyboard-extra-keys` | no | unknown — same modules | MIT | medium | S |
| Show on-screen keyboard | OSK also with a hardware keyboard | `org.gnome.desktop.a11y.applications` `screen-keyboard-enabled` | has | yes | MIT | skip | – |
| Gestures (power key actions) | Double-press power opens an app; side button opens an app; press & hold opens the power menu, a digital assistant or stay-awake | `vibeos.Shell` `power-double-press-app`, `side-key-app`, `power-key-hold`; read by the extension's `keylaunch.js` | no | unknown — shell@atoll imports powerkey.js (wake) but not keylaunch.js; side key needs `NS_CAP_SIDE_KEY` | MIT | high | M |
| Mouse, touchpad, repeat keys | Pointer speed, natural scrolling, left-handed, tap to click, repeat delay/rate | `org.gnome.desktop.peripherals.*` | has | yes | MIT | skip | – |
| Date and time | Automatic NTP, automatic time zone, zone picker, 24-hour clock | `org.freedesktop.timedate1` `SetNTP`/`SetTimezone`; `org.gnome.desktop.datetime` `automatic-timezone`; `org.gnome.desktop.interface` `clock-format` | has | yes | MIT | skip | – |
| Users | Real name, photo (camera or file), account type, other users, remove photo | AccountsService (`SetRealName`, `SetIconFile`, `SetAccountType`), camera via the portal | has (password dialog already patched: `change-pin`) | yes | MIT | skip | – |
| Software information, about | Device model, OS, kernel, build, memory, storage, processor, settings version | `/etc/os-release`, `uname`, `/proc` (info only) | has | yes | MIT | skip | – |
| System updates | Opens Software to download and install | `vibeos.Software` D-Bus/apps | has | yes | MIT | skip | – |

### Security and privacy, lock screen

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Screen lock type | Swipe, pattern, or PIN; a pattern or PIN becomes the account password | `vibeos.Shell` `lock-type`; the change goes through `vibeos-set-screen-lock` (pkexec, root side), `vibeos-set-own-password` (PAM-checked), and the keyring rekey | no (GNOME's lock screen has no pattern; PIN comes through the fork's `change-pin` patch) | partly — Atoll's `atoll-password` carries the same helpers; the pattern UI (`ns-pattern.c`, GPL-3.0+) has no GNOME lock-screen consumer | UI MIT, flow GPL-3.0+ | medium | M |
| Fingerprint setup | Enroll, rename, delete fingerprints with Android's flow for a power-key sensor | fprintd D-Bus (`ns-fprint.c`), confirmation via polkit `net.reactivated.fprint.device.enroll` | has (Users panel, GNOME's own flow) | yes | flow GPL-3.0+ | skip | – |
| Lock-screen notifications | Apps' icons below the clock while locked | `org.gnome.desktop.notifications` `show-in-lock-screen` | partly (global) | yes | MIT | skip | – |
| Location services and accuracy | On/off, accuracy level, per-app access list | `org.gnome.system.location` `enabled`/`max-accuracy-level`; per-app from `org.freedesktop.impl.portal.PermissionStore` | has | yes | MIT | skip | – |
| Camera and microphone access | Deny all apps | `org.gnome.desktop.privacy` `disable-camera`, `disable-microphone` | has | yes | MIT | skip | – |
| Recent files, trash, temporary files | Remember recent files, keep for N days, auto-empty trash and temp | `org.gnome.desktop.privacy` `remember-recent-files`, `recent-files-max-age`, `remove-old-trash-files`, `remove-old-temp-files`, `old-files-age` | has (usage page) | yes | MIT | skip | – |
| Accessibility rows | High contrast, reduce animations, pointer size, screen reader, sticky/slow/bounce keys | `org.gnome.desktop.a11y.*`, `org.gnome.desktop.interface` `enable-animations` (inverted) | has | yes | MIT | skip | – |

### Apps and notifications

| Setting | What it does | VibeOS stores/applies | GNOME 51 | Atoll backend | Licence | Priority | Effort |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Do not disturb | No banners; notifications wait in the list | `org.gnome.desktop.notifications` `show-banners` (inverted) | has | yes | MIT | skip | – |
| App notifications | Allow, pop-ups, show on the lock screen, per app | `org.gnome.desktop.notifications` + relocatable `application` schema at `/org/gnome/desktop/notifications/application/<munged id>/` | has (incl. lock screen row) | yes | MIT | skip | – |
| App permissions | Allow / ask / deny per permission (location, camera, microphone, contacts, calendar, phone, SMS, files, network, background) for flatpak and sandboxed apps | the desktop permission store, read and written through `org.freedesktop.impl.portal.PermissionStore` (`SetPermission`); `vibeos-sandbox` and the portals read it | partly (has permission pages; no ask-grouped page) | yes | MIT | medium | M |
| App storage and cache | App size, user data, cache, total; clear cache | computed sizes (info); clear runs per app | partly | yes | MIT | low | M |
| Android apps | Start Android to manage permissions, storage, uninstall; version, memory | managed by the Android side (info) | no | no | MIT | skip | – |
| Default apps | Browser, email, calendar, music, video, photos | freedesktop mimeapps via `g_app_info_set_as_default_for_type` | has | yes | MIT | skip | – |
| Emergency alerts | Extreme, severe, public safety, Amber, test alerts on/off | gsettings `org.freedesktop.cbd` `send-notifications`, `send-notifications-filter` (nothing reads `levels`); row shown only where cellbroadcastd's schema is | no | yes, with `cellbroadcastd` (`atoll-phone` recommends it) and ModemManager `+atoll3` | MIT | open (fork PR #6) | M |
| Online accounts | Google, Microsoft 365 (OAuth in browser), Nextcloud, WebDAV, IMAP/SMTP mail with server lookups, Kerberos; add, sign in, remove | GNOME Online Accounts `goa-daemon` (`AddAccount`, `EnsureCredentials`); server checks reworked from GOA (`ns-accounts-net.c`) | has | yes | MIT (ns-accounts-net: from GOA, check) | skip | – |

## The first eight ports

One patch branch per pull request, branch from the fork's `atoll-51`, named after the fork's
`PATCHES.md` style. Ordered by value per effort; the owner decides.

As of `+atoll9`: 1, 2 (without "Vibrate while ringing"), 4 (without the clients), 6 (over WirePlumber's
sinks) and the word suggestions, auto-correction and full stop for two spaces of 7 are in. 3 and 5 are
open pull requests: 3 waits for something that reads its key, 5 for `cellbroadcastd` on the phones. 8 is not started.

| # | Port | Branch | Why first | Effort |
| --- | --- | --- | --- | --- |
| 1 | Vibration intensity slider (feedbackd `max-haptic-strength`) | `haptic-strength` | Daily use, one key, backend present (feedbackd in the base image). Self-check: motor detection copy `ns-motor.c` (MIT). | S |
| 2 | Sound mode: Sound / Vibrate / Mute (feedbackd `profile`) + Vibrate while ringing row | `sound-mode` | Daily use, pairs with #1; `vibrate-while-ringing` needs a decision on Atoll's dialer — may ship without it. | M |
| 3 | Tap to wake (`vibeos.Shell` `double-tap-wake`) | `tap-to-wake` | One switch; shell@atoll already imports VibeOS's power module. Confirm the reading module first. | S |
| 4 | Hotspot band picker and connected clients (NM connection) | `hotspot-band` | Upstream's hotspot has neither; backend is NetworkManager on every Atoll image. | S |
| 5 | Emergency alerts page (`org.freedesktop.cbd` `send-notifications-filter`) | `emergency-alerts` | Safety-relevant and missing upstream; a page of Notifications, which is there only with the daemon. | M |
| 6 | Ring and alarm volume rows (`vibeos.Dialer` `ring-volume`, `vibeos.Clock` `alarm-volume`) | `ring-volume` | Daily use; the Atoll side needs consumers (GNOME Calls's ringer and the gnome-clocks fork) — settle before merging. | M |
| 7 | Keyboard settings: text correction, terminal keys, OSK choice (`vibeos.Shell` `keyboard-*`) | `keyboard-settings` | shell@atoll imports wordsuggestions.js and keyboardshell.js; the keys are all in one schema. | M |
| 8 | Bold text (`vibeos.Interface` `bold-text`) | `bold-text` | Upstream has text size but no bold text; small, but first settle which component applies it on Atoll. | S |

Deferred on purpose: the home screen and icon rows (no consumer on Atoll — GNOME Mobile owns the
grid), fingerprint setup (upstream has it), APN, network mode, VPN import, proxy, printers, suspend
(upstream has them all), and the lock-screen pattern type (needs GNOME's lock screen to learn
patterns first; the fork's `change-pin` patch covers PINs).
