# hylki

[Hylki](https://github.com/hyprlab/hylki), an email client for GNOME (Rust, GTK 4, libadwaita; AGPL-3.0-or-later), as a
Debian sid package on arm64 and amd64. Debian has none. It is Atoll's email app since 0.1.46: `atoll-apps`
recommends it, new images have it, and `mailto:` links and message files are Hylki's where nothing else was chosen (the
role `mail` in `atoll/session/apps`).

`build.sh` downloads the tarball of a release tag, checks its sha256, puts the crates that `Cargo.lock` names into a second
source tarball, and builds it with `debian/` here. There is no fork: Hylki changes fast, so what Atoll needs is a short
patch series. What upstream has taken since comes as upstream's commit, in upstream's order, without its changelog and
manual; it is all in 2.5.0-beta.1, so the next stable release drops it.

| Patch | For | Upstream |
| --- | --- | --- |
| `0001-compose-phone-page` | New Message and `mailto:` show the composer on a phone, with the cursor in it | [#924](https://github.com/hyprlab/hylki/pull/924), upstream's version [a488a7fa](https://github.com/hyprlab/hylki/commit/a488a7fa) |
| `0003-reader-phone-width` | the reader is no wider than the phone from the first message on | [#925](https://github.com/hyprlab/hylki/pull/925), upstream's version [afe450ed](https://github.com/hyprlab/hylki/commit/afe450ed) |
| `0002-compose-phone-header` | "Send" stays on the screen, whatever the language and the text size | [#926](https://github.com/hyprlab/hylki/pull/926), upstream's version [364d8111](https://github.com/hyprlab/hylki/commit/364d8111) |
| `upstream-window-close-button` | the close button stays on the screen after a side panel was dragged wide | [a4c2f9dd](https://github.com/hyprlab/hylki/commit/a4c2f9dd) |
| `upstream-switch-size` | switches large enough for a finger; the two settings patches build on it | [49f4d718](https://github.com/hyprlab/hylki/commit/49f4d718) |
| `0004-sidebar-phone-width` | with large text the window is no wider than the phone | [#928](https://github.com/hyprlab/hylki/pull/928), upstream's version [83ad8a15](https://github.com/hyprlab/hylki/commit/83ad8a15) |
| `0005-reader-large-text` | the same for the reader, and for a long account address | [#929](https://github.com/hyprlab/hylki/pull/929), upstream's version [1e261669](https://github.com/hyprlab/hylki/commit/1e261669) |
| `upstream-remote-bar` | the bar for remote content goes by its width, also after the text size changed | [e79d7c47](https://github.com/hyprlab/hylki/commit/e79d7c47) |
| `0006-welcome-phone-width` | the first-run window fits, with Back and Close | [#927](https://github.com/hyprlab/hylki/pull/927), upstream's version [9381edfc](https://github.com/hyprlab/hylki/commit/9381edfc) |
| `upstream-reader-date` | the date above a message stays on the screen with large text | [c97426b4](https://github.com/hyprlab/hylki/commit/c97426b4) |
| `upstream-settings-accounts` | the accounts in the settings fit | [ce63a22c](https://github.com/hyprlab/hylki/commit/ce63a22c) |
| `upstream-settings-large-text` | every page of the settings fits with large text | [9d4d781d](https://github.com/hyprlab/hylki/commit/9d4d781d) |
| `0007-dialogs-phone-width` | a question is no wider than the phone, such as where a file given to Hylki goes | to be filed |
| `0008-message-window-phone` | a message file (`.eml`) in a window of its own fits | to be filed |
| `0011-lightbox-phone-width` | the preview of a picture or a PDF fits | to be filed |
| `0012-print-preview-phone` | the print preview fits, a page as wide as the phone | to be filed |
| `0013-welcome-low` | the first-run window's button is in reach on a phone on its side | to be filed |
| `0014-sheets-large-text` | sheets and the list of shortcuts fit with large text | to be filed |
| `0015-attachments-touch` | a tap opens an attachment, and its Download button is large enough for a finger | to be filed |
| `0016-select-by-touch` | "Select" in the menu of a held message, then taps select more | to be filed |
| `0017-compose-text-size` | the composer fits after the text size changed while it is open | to be filed |
| `0019-compose-cursor-kept` | the cursor stays in a new message, and letters typed while it is out of one are no shortcuts | to be filed |
| `atoll-1-run-in-background` | goes on for new mail when its window is closed | Atoll's own |
| `atoll-2-no-calendar-contacts` | no Calendar and Contacts pages: GNOME's apps have them | Atoll's own |
| `atoll-3-no-single-keys-on-phone` | single keys are no shortcuts in the phone layout, nor in any while a message is written | Atoll's own |

Atoll's two change defaults of a new installation; the switches in Hylki's settings are still there. Upstream's package
differs in one more thing: it adds upstream's apt source, which would bring upstream's package over this one. Without it
Hylki's updater is off too.

In the background it keeps about 350 MB (x86-64, software rendering, one account with 258 messages, 2026-12-30): 326 MB of
its own and 25 MB of WebKit's network process. About 120 MB of that are pages of files, which the kernel can drop. Freed
memory is given back already (`malloc_trim` finds nothing), and a single malloc arena saves 17 MB. Started without a
window (`hylki --hidden`) it is 182 MB, 21 MB and 102 MB for a WebKit process: the window that was once drawn is
the largest part that could go, and that is a change in Hylki, not a setting.

`test.sh` installs upstream's package first and sees that a message cannot be sent with it on a phone in German and a
message file is cut off, then ours, where both fit (`phone.sh`, 360x780 on a headless sway). Nothing is sent, and the
account is invented.

2.4.1 is not yet tested on a phone. 2.3.2-1+atoll1 is in use on a OnePlus 6T. `measure-phone.sh` says there within a minute
what Hylki costs with its window closed (memory, processor, wake-ups, the battery's draw), and with `night` what the battery
lost between two calls. It changes nothing.

## Build and test locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/hylki/build.sh /src/out
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/hylki/test.sh /src/out
```

## A new Hylki release

Set `UPSTREAM`, `SHA` and `VERSION` in `build.sh`, the two hashes of upstream's packages in `test.sh`, and add the version to
`debian/changelog`. Drop the patches upstream has taken.

Hylki's own unit tests do not run in the package build. With the whole series 2295 pass and three fail
(`config::snapshot_tests`: `privacy_defaults_differ_only_in_the_applied_flags`, `privacy_toml`, `settings_bundle`): they
write down the defaults that Atoll's two patches change.

## Release

Tag `pkg/hylki/<version>` (`VERSION` in `build.sh`) publishes the debs, the source package and `SHA256SUMS` as a GitHub
release.
