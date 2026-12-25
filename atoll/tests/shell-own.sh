#!/bin/sh
# shell-own.sh SHELL TEST...: tests from gnome-shell-mobile's own tests/shell, on the installed GNOME Shell Mobile.
# The package is built without them (-Dtests=false: they need mutter's test library, which a phone has no use for), so
# they are taken from the commit that build.sh pins. MetaTest, that library, only gives them a monitor here: the shell
# starts with a virtual one of the same size instead. SHELL_TESTS, if set, is a directory with the tests: no download.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
bin=$(dirname "$(command -v "$1")"); shift
build=$here/../mobile-shell/build.sh
commit=$(sed -n 's/^SHELL_COMMIT=//p' "$build")
url=$(sed -n 's/^SHELL_URL=//p' "$build")
t=$(mktemp -d)
bus=
trap '[ -z "$bus" ] || kill "$bus" 2> /dev/null; rm -rf "${t:?}"' EXIT
FAILS=0

# a system bus with nothing on it, as a container has none: the shell does not start without one
dbus-daemon --session --address="unix:path=$t/system_bus" --nofork --nopidfile > /dev/null 2>&1 &
bus=$!
i=0
until [ -S "$t/system_bus" ]; do
	i=$((i + 1))
	[ $i -lt 100 ] || { echo "no system bus" >&2; exit 1; }
	sleep 0.1
done

for name; do
	d=$t/$name
	mkdir -p "$d/bin"; mkdir -m 700 "$d/run"
	if [ -n "${SHELL_TESTS:-}" ]; then
		cp "$SHELL_TESTS/$name.js" "$d/orig.js"
	else
		curl -fsSL --retry 5 --retry-delay 5 -o "$d/orig.js" "https://raw.githubusercontent.com/${url#https://github.com/}/$commit/tests/shell/$name.js"
	fi
	size=$(sed -n 's/.*MetaTest\.TestMonitor\.new(global\.context, \([0-9]*\), \([0-9]*\),.*/\1x\2/p' "$d/orig.js")
	case $size in *[0-9]x[0-9]*) ;; *) echo "$name: not one TestMonitor: '$size'" >&2; exit 1 ;; esac
	sed -e '/gi:\/\/MetaTest/d' -e 's/MetaTest\.TestMonitor\.new([^;]*;/({destroy() {}});/' "$d/orig.js" > "$d/$name.js"
	! grep -q MetaTest "$d/$name.js" || { echo "$name: needs more of MetaTest than a monitor" >&2; exit 1; }
	# the shell's own tool to run them, with that size instead of its own; it looks for the shell beside itself
	sed "s/1280x720/$size/" "$bin/gnome-shell-test-tool" > "$d/bin/tool"
	grep -q "$size" "$d/bin/tool" || { echo "gnome-shell-test-tool has no 1280x720 any more" >&2; exit 1; }
	ln -s "$bin/gnome-shell" "$d/bin/gnome-shell"
	# G_RESOURCE_OVERLAYS stays: with it a changed file can be tried without a build
	if (
		export HOME="$d" XDG_RUNTIME_DIR="$d/run" XDG_CACHE_HOME="$d/cache" XDG_DATA_HOME="$d/data" LANG=C.UTF-8 \
			GNOME_SHELL_SESSION_MODE=user DBUS_SYSTEM_BUS_ADDRESS="unix:path=$t/system_bus" \
			LIBGL_ALWAYS_SOFTWARE=1 MESA_SHADER_CACHE_DISABLE=1
		timeout -k 10 "${SHELL_TIMEOUT:-300}" dbus-run-session -- python3 "$d/bin/tool" --headless "$d/$name.js"
	) > "$d/log" 2>&1; then
		echo "  ok: $name ($size)"
	else
		echo "  FAIL: $name ($size)"; tail -n 60 "$d/log"; FAILS=$((FAILS + 1))
	fi
done
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
