# compass

[Compass](https://github.com/atoll-os/compass) (GPL-3.0-or-later), Atoll's own compass in place of VibeOS's, as the Debian
package `atoll-compass`. GJS and TypeScript, one package for all architectures. What it shows and what the heading refers
to is in the app's own README.

`build.sh` takes the app at a pinned commit, installs [gjsify](https://github.com/gjsify/gjsify) at a pinned version and
the dependencies of the app's lock file, checks types and translations, runs the unit tests (among them the test values
NOAA publishes for the World Magnetic Model) and packs the deb with the app's `scripts/package.mjs`. It writes the source
tarball next to it.

`test.sh` installs the deb in a fresh container with only what it depends on, then runs the app's window tests against the
installed command, with python-dbusmock in the place of iio-sensor-proxy and GeoClue. No sensor is read.

Not yet tested on a phone.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/compass/build.sh /src/out
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/compass/test.sh /src/out
```

Another place for the commit, such as a clone: `-v /path/to/compass:/app:ro,z -e COMPASS_URL=/app`.

## Release

Set `COMMIT` and `VERSION` in `build.sh`. The tag `pkg/atoll-compass/<version>` then publishes the deb, `SHA256SUMS` and the
source tarball as a GitHub release. The package has to be in Atoll's archive before `atoll-apps` with its dependency on it
is released: until then `atoll-apps` does not install.
