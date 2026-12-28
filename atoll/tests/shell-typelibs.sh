#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# shell-typelibs.sh: atoll-mobile-shell depends on the package of every GObject library its JavaScript loads (gi://NAME). They
# are loaded by name, so dpkg-shlibdeps does not see them, and one that is missing shows only as its part of the shell
# is used: the login page of a Wi-Fi network without WebKit. For the installed package, whose Depends= apt has brought.
# The names are read from the scripts in the package's own files. An import in a try block (Malcontent) is a choice
# and listed here. Not checked: whether each library loads, and the versions.
set -eu
PKG=atoll-mobile-shell PREFIX=/opt/gnome-mobile
OPTIONAL="Malcontent"
command -v gresource > /dev/null || { echo "no gresource (libglib2.0-bin)" >&2; exit 2; }
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT

echo "$PKG $(dpkg-query -W -f '${Version}' $PKG): the libraries its scripts load"
dpkg-query -W -f '${Depends}' $PKG | tr ',' '\n' | sed 's/^ *//; s/[ :|].*//' | sort -u > "$t/depends"
for f in $(find $PREFIX/lib $PREFIX/libexec $PREFIX/bin $PREFIX/share/gnome-shell -type f); do
	for js in $(gresource list "$f" 2> /dev/null | grep '\.js$'); do
		# NAME VERSION FILE; no version is -
		gresource extract "$f" "$js" | grep -v '^ *\(//\|\*\)' |
			sed -n "s,.*['\"]gi://\([A-Za-z0-9]*\)?version=\([0-9.]*\)['\"].*,\1 \2 $js,p
				s,.*['\"]gi://\([A-Za-z0-9]*\)['\"].*,\1 - $js,p
				s,.*gi\.require(['\"]\([A-Za-z0-9]*\)['\"] *\, *['\"]\([0-9.]*\)['\"].*,\1 \2 $js,p"
	done
done | sort -u > "$t/loads"
n=$(cut -d ' ' -f 1 "$t/loads" | sort -u | wc -l)
if grep -q '^WebKit ' "$t/loads" && [ "$n" -gt 40 ]; then ok "$n names found, WebKit among them"; else fail "only $n names found"; fi

for name in $(cut -d ' ' -f 1 "$t/loads" | sort -u); do
	case " $OPTIONAL " in *" $name "*) continue ;; esac
	[ "$name" != cairo ] || continue	# GJS's own module
	[ -z "$(find $PREFIX/lib -name "$name-*.typelib")" ] || continue
	v=$(awk -v n="$name" '$1 == n && $2 != "-" { print $2; exit }' "$t/loads")
	lib=$(find /usr/lib -path "*/girepository-1.0/$name-${v:-*}.typelib" | sort | tail -n 1)
	by=$(awk -v n="$name" '$1 == n { print $3; exit }' "$t/loads")
	if [ -z "$lib" ]; then fail "$name${v:+ $v} is not installed ($by)"; continue; fi
	p=$(dpkg-query -S "$lib" | cut -d : -f 1)
	grep -qx "$p" "$t/depends" || fail "$name is in $p, which $PKG does not depend on ($by)"
done
[ $FAILS = 0 ] && ok "each is the package's own or in a package it depends on" || { echo "$FAILS failed"; exit 1; }
