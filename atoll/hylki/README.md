# hylki

[Hylki](https://github.com/hyprlab/hylki), an email client for GNOME (Rust, GTK 4, libadwaita; AGPL-3.0-or-later), as a
Debian sid package on arm64 and amd64. Debian has none. It is Atoll's email app since 0.1.46: `atoll-apps`
recommends it, new images have it, and `mailto:` links and message files are Hylki's where nothing else was chosen (the
role `mail` in `atoll/session/apps`).

`build.sh` downloads the tarball of a release tag, checks its sha256, puts the crates that `Cargo.lock` names into a second
source tarball, and builds it with `debian/` here. There is no fork: Hylki changes fast, so what Atoll needs is a short
patch series.

| Patch | For | Upstream |
| --- | --- | --- |
| `0001-compose-phone-page` | New Message and `mailto:` show the composer on a phone, with the cursor in it | file by hand |
| `0002-compose-phone-header` | "Send" stays on the screen, whatever the language and the text size | file by hand |
| `0003-reader-phone-width` | the reader is no wider than the phone from the first message on | file by hand |
| `0004-sidebar-phone-width` | with large text the window is no wider than the phone | file by hand |
| `0005-reader-large-text` | the same for the reader, and for a long account address | file by hand |
| `0006-welcome-phone-width` | the first-run window fits, with Back and Close | file by hand |
| `atoll-1-run-in-background` | goes on for new mail when its window is closed | Atoll's own |
| `atoll-2-no-calendar-contacts` | no Calendar and Contacts pages: GNOME's apps have them | Atoll's own |

Atoll's two change defaults of a new installation; the switches in Hylki's settings are still there. Upstream's package
differs in one more thing: it adds upstream's apt source, which would bring upstream's package over this one. Without it
Hylki's updater is off too.

In the background it keeps about 350 MB (x86-64, software rendering, one account with 258 messages, 2026-12-30): 326 MB of
its own and 25 MB of WebKit's network process. About 120 MB of that are pages of files, which the kernel can drop. Freed
memory is given back already (`malloc_trim` finds nothing), and a single malloc arena saves 17 MB. Started without a
window (`hylki --hidden`) it is 182 MB, 21 MB and 102 MB for a WebKit process: the window that was once drawn is
the largest part that could go, and that is a change in Hylki, not a setting.

`test.sh` installs upstream's package first and sees that a message cannot be sent with it on a phone in German, then ours,
where it can (`phone.sh`, 360x780 on a headless sway). Nothing is sent, and the account is invented.

This build is not yet tested on a phone; upstream's Flatpak was used on the OnePlus 6T, where the first-run window was cut off
on both sides. `measure-phone.sh` says there within a minute what Hylki costs with its window closed (memory,
processor, wake-ups, the battery's draw), and with `night` what the battery lost between two calls. It changes nothing.

## Build and test locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/hylki/build.sh /src/out
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/hylki/test.sh /src/out
```

## A new Hylki release

Set `UPSTREAM`, `SHA` and `VERSION` in `build.sh`, the two hashes of upstream's packages in `test.sh`, and add the version to
`debian/changelog`. Drop the patches upstream has taken.

Hylki's own unit tests do not run in the package build. With the whole series 2156 pass and three fail
(`config::snapshot_tests`: `privacy_defaults_differ_only_in_the_applied_flags`, `privacy_toml`, `settings_bundle`): they
write down the defaults that Atoll's two patches change.

## Release

Tag `pkg/hylki/<version>` (`VERSION` in `build.sh`) publishes the debs, the source package and `SHA256SUMS` as a GitHub
release.
