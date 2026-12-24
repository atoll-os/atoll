# AGENTS.md

Atoll is an OS for desktop and phone: a fork of [VibeOS](https://github.com/pulpoff/vibeos) on Debian sid for Preview 1
(Fedora Atomic, with image-based updates, after it), with GNOME Shell Mobile's own UI and Adwaita. What it is: [.github/README.md](.github/README.md). The plan and
its order live in werkstatt (`docs/projects/vibeos-fork.md`, `docs/projects/atoll-roadmap.md`)
when this repository is checked out there.

## Two layers in one tree

| Where | Whose | How it changes |
| --- | --- | --- |
| everything VibeOS has (`apps/`, `extension/`, `session/`, `image/`, `patches/`, `debian/`, the root `README.md`, …) | VibeOS's | not here: a fix goes to VibeOS as a pull request, Atoll gets it with the next merge |
| `atoll/` (source package `atoll`, with the extension in `atoll/shell-atoll/`), `.github/`, this file | Atoll's | here, on `main` |

- **Never edit a VibeOS file on Atoll's `main`.** A change there costs a conflict at every merge.
  If Atoll needs one, make it a VibeOS pull request: a branch from VibeOS's `main`, one fix per
  pull request, each with its test, opened at `pulpoff/vibeos` from `JumpLink/vibeos`.
- **Merging VibeOS:** `git fetch vibeos && git merge vibeos/main` with the message
  `Atoll: merge VibeOS <version>` at every VibeOS release, before other work that day.
- Atoll's packages are their own Debian source package in `atoll/` (`atoll/debian/`), so VibeOS's
  `debian/control` never needs a change. A new Atoll package is a binary package there.
- A build of a Debian package (`atoll/patched-packages/sets.list`, an app's `build.sh`) has Debian's
  version plus `+atollN`. Where sid has a rebuild of that version (`+bN`, the highest of arm64 and
  amd64), ours goes after it: `51.0-1+b1+atoll3`, not `51.0-1+atoll3`. `+b1` sorts after `+atoll3`,
  and `unattended-upgrades` never goes down a version, whatever the pin says: a phone with Debian's
  `+b1` would keep it. The pin (`atoll-builds.pref`) keeps a later `+b2` away. `DEBIAN` and the source
  stay `51.0-1`: a rebuild has no source of its own. No package is built anew only for this.
- `shell@atoll` and VibeOS's `shell@vibeos` are never enabled together: both patch the same
  places of the shell. `shell@atoll` imports nothing from `shell@vibeos`; a module it needs is
  copied into `atoll/shell-atoll/`, with a note of its origin.

## Tests

- Every package, patch and shell module has a test that runs without the phone where it can
  (headless gnome-shell, as `extension/tests/lock-fail-closed.sh` does; flatpak on an installation
  of its own, as `atoll/tests/flatpak-remotes.sh` does), and a measurement on the device where not.
- A test must fail without the change it checks. Run it both ways before committing.
- `atoll/debian/rules` runs the tests that need neither network nor root. CI
  (`.github/workflows/ci.yml`, GitHub's arm64 runners in `debian:sid`) builds Atoll's and VibeOS's
  packages with their tests and runs the rest that needs no device (`.github/ci/headless-tests.sh`
  says which, and why the others are not).

## Commits

- Subject `<area>: <what is true now>`, as VibeOS writes them: `Atoll:` for the fork as a whole
  and merges, `atoll-flatpak-defaults:` (or the package's name) for a package, `shell-atoll:` for
  the extension. A blank line, a body that says why, and the trailer `Assisted-by: AI coding agent`.
  No `Signed-off-by`.
- In this repository no unmeasured claims: a number in a commit, README or changelog was measured,
  and says on what.

## Privacy

Public repository. Never commit a phone number, IMEI, ICCID, IMSI, serial number, MAC or IP
address, contacts, mail addresses other than the maintainer's, passwords or keys. Mask them in
logs before they go into a commit, an issue or a pull request.

## Upstream

Agents do not file issues, comments or pull requests at GNOME or other third-party projects. A
change meant for one goes into an issue here titled `Upstream (<project>, file by hand): …`.
VibeOS is the exception: its developer asked for our pull requests.
