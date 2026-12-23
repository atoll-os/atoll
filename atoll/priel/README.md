# priel

[Priel](https://github.com/atoll-os/priel), touch-first Adwaita widgets on GTK 4 and libadwaita, as Debian sid packages
on arm64 and amd64: `libpriel-0-0` (the library), `gir1.2-priel-0` (the typelib, for GJS and Python) and
`libpriel-0-dev` (headers, `priel-0.pc`, `Priel-0.gir`, and `priel-0.vapi` for Vala). The library is
LGPL-2.1-or-later; what else is in it is in `debian/copyright`. `gnome-contacts` (`atoll/contacts`) is the first package
that depends on them.

`build.sh` downloads the tarball of a Priel release tag, checks its sha256, builds it with `debian/` here (GTK 4.22 and
libadwaita 1.9 or newer, Priel's own floor) and runs lintian. Priel's own tests are not run by the build.

`test.sh` installs the packages in a fresh container: GJS loads Priel and shows a `FilterChip` on Xvfb with only the
library and typelib installed, then a C program is built with what `libpriel-0-dev` pulls in, and a Vala program with
`valac --pkg priel-0`.

## Build and test locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/priel/build.sh /src/out
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/priel/test.sh /src/out
```

## A new Priel release

Set `UPSTREAM`, `SHA` and `VERSION` in `build.sh` and add the same version to `debian/changelog`.

## Release

Tag `pkg/atoll-priel/<version>` (`VERSION` in `build.sh`) publishes the debs, the source package and `SHA256SUMS` as a
GitHub release.
