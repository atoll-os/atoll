#!/bin/sh
# SPDX-FileCopyrightText: The Atoll authors
# SPDX-License-Identifier: MIT
# fetch-release.sh ARCH OUTDIR: the atoll-mobile-shell package of build.sh's VERSION from the release of its tag, checked
# against its SHA256SUMS. A pull request that raises VERSION comes before that release: only then, and it says so, the
# newest one there is. Anything else that goes wrong is an error. Prints the package's file name as its last line.
# GH_TOKEN, if set, is for GitHub's API, which allows few requests without one. RELEASES_URL and RELEASES_API, if set,
# are other places than GitHub. Needs curl and jq.
set -eu
arch=$1 out=$2
here=$(cd "$(dirname "$0")" && pwd)
url=${RELEASES_URL:-https://github.com/atoll-os/atoll/releases/download}
api=${RELEASES_API:-https://api.github.com/repos/atoll-os/atoll/releases}
tag=pkg/atoll-mobile-shell/
v=$(sed -n 's/^VERSION=//p' "$here/build.sh")
[ -n "$v" ] || { echo "fetch-release.sh: no VERSION in build.sh" >&2; exit 1; }

# get URL FILE: prints the HTTP status, and fails where there is none (no network, no such host)
get() {
	curl -sSL --retry 3 --retry-delay 5 -o "$2" -w '%{http_code}' "$1"
}
# ask URL FILE: the same from the API, with the token (not to be sent where a download redirects to)
ask() {
	curl -sSL --retry 3 --retry-delay 5 ${GH_TOKEN:+-H "Authorization: Bearer $GH_TOKEN"} -o "$2" -w '%{http_code}' "$1"
}
die() {
	echo "fetch-release.sh: $*" >&2
	exit 1
}

t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir -p "$out"

code=$(ask "$api/tags/$(printf %s "$tag$v" | jq -sRr @uri)" "$t/release")
case $code in
200) ;;
404)
	page=1
	while :; do
		code=$(ask "$api?per_page=100&page=$page" "$t/page")
		[ "$code" = 200 ] || die "the list of releases: HTTP $code"
		[ "$(jq length "$t/page")" -gt 0 ] || break
		jq -r --arg t "$tag" '.[] | select(.draft or .prerelease | not) | .tag_name | select(startswith($t)) | ltrimstr($t)' \
			"$t/page" >> "$t/versions"
		page=$((page + 1))
	done
	last=$(sort -V "$t/versions" | tail -n 1)
	[ -n "$last" ] || die "no release of atoll-mobile-shell at all"
	echo "::warning::atoll-mobile-shell $v (VERSION in build.sh) is not released yet: the tests run with $last, the newest release"
	v=$last
	;;
*) die "the release $tag$v: HTTP $code" ;;
esac

f=atoll-mobile-shell_${v}_$arch.deb
for n in "$f" SHA256SUMS; do
	code=$(get "$url/$tag$v/$n" "$t/$n")
	[ "$code" = 200 ] || die "$n of the release $tag$v: HTTP $code"
done
grep -F "  $f" "$t/SHA256SUMS" > "$t/sum" || die "$f is not in SHA256SUMS"
(cd "$t" && sha256sum -c sum)
mv "$t/$f" "$out/"
echo "$f"
