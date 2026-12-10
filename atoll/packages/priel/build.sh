#!/bin/sh
# build.sh [OUTDIR]: builds the Debian packages of Priel (source `priel`) from the Priel commit named in the commit
# file, in a Debian sid container or chroot with build-essential, devscripts, equivs, git and xz-utils installed (the
# workflow's job does). OUTDIR (./out by default) gets the binary packages and the source package (.dsc, .orig,
# .debian.tar.*), which the LGPL asks for. The orig tarball is a git archive of that commit, so the same commit gives
# the same source.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "${1:-out}"
out=$(cd "${1:-out}" && pwd)

commit=$(cat "$here/commit")
ver=$(dpkg-parsechangelog -l "$here/debian/changelog" -S Version)
uver=${ver%-*}
# the version names the commit it was built from, and the Priel version it will be
[ "${uver##*.}" = "$(echo "$commit" | cut -c1-7)" ] ||
	{ echo "build.sh: changelog $ver does not end in the commit $commit" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

git init -q priel.git
git -C priel.git fetch -q --depth 1 "${PRIEL_GIT:-https://github.com/JumpLink/priel.git}" "$commit"
[ "$(git -C priel.git rev-parse FETCH_HEAD)" = "$commit" ] || { echo "build.sh: fetched another commit than $commit" >&2; exit 1; }
git -C priel.git show "$commit:meson.build" | grep -q "version: '${uver%%~*}'" ||
	{ echo "build.sh: meson.build at $commit is not version ${uver%%~*}" >&2; exit 1; }
git -C priel.git archive --format=tar --prefix="priel-$uver/" "$commit" | xz -9 > "priel_$uver.orig.tar.xz"

tar -xf "priel_$uver.orig.tar.xz"
cd "priel-$uver"
cp -r "$here/debian" debian
mk-build-deps -i -r -t 'apt-get -y -qq --no-install-recommends' debian/control > "$work/deps.log" 2>&1 ||
	{ tail -30 "$work/deps.log"; exit 1; }

DEB_BUILD_OPTIONS="parallel=$(nproc)" dpkg-buildpackage -us -uc > "$work/build.log" 2>&1 ||
	{ tail -40 "$work/build.log"; exit 1; }
cd ..
cp ./*.deb ./*.dsc ./*.orig.tar.* ./*.debian.tar.* ./*.changes ./*.buildinfo "$out/"
ls "$out"
