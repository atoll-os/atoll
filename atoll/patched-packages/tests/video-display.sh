#!/bin/sh
# SPDX-FileCopyrightText: The Atoll authors
# SPDX-License-Identifier: MIT
# video-display.sh: can an app still draw with OpenGL after a video in it is gone? GTK's sink shares its EGL display with
# GStreamer, which must not end it (#357). In a headless GNOME Shell an app plays a green video, puts a blue page in its
# place, then makes that white and opens a red menu on it. The video has to be seen, its frames stay textures of OpenGL
# (no copies), and so have the page, the menu and the change. Once with the renderer GTK chooses without Vulkan, once
# with OpenGL, and with Vulkan where there is a driver, which has no such trouble but plays the same videos.
#   EXPECT=broken  passes if the window stands still or the app dies without Vulkan: run it so against Debian's package
#                  first, or a pass says nothing.
#   GNOME_SHELL=/opt/gnome-mobile/bin/gnome-shell  the shell to use
#   RENDERERS="default gl vulkan"                  what to try
# Needs gnome-shell, gjs, dbus-daemon, gir1.2-gtk-4.0, gstreamer1.0-plugins-base and gstreamer1.0-tools; for Vulkan
# mesa-vulkan-drivers.
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
shell=${GNOME_SHELL:-gnome-shell}
data=/usr/local/share:/usr/share
case $shell in */gnome-mobile/*) data=${shell%/bin/*}/share:$data ;; esac
gst-launch-1.0 -q videotestsrc pattern=green num-buffers=150 ! video/x-raw,width=320,height=240,framerate=30/1 ! \
	theoraenc ! oggmux ! filesink location="$t/green.ogv"

fails=0
for renderer in ${RENDERERS:-default gl vulkan}; do
	if [ $renderer = vulkan ] && ! ls /usr/share/vulkan/icd.d/*.json > /dev/null 2>&1; then
		echo "  vulkan: no driver, skipped"
		continue
	fi
	r=$t/$renderer
	mkdir "$r" "$r/home"
	mkdir -m 700 "$r/run"
	: > "$r/out"
	case $renderer in
	default) set -- VK_DRIVER_FILES=/nonexistent ;;
	*) set -- GSK_RENDERER=$renderer ;;
	esac
	env -i PATH=/usr/bin:/bin HOME="$r/home" XDG_RUNTIME_DIR="$r/run" LANG=C.UTF-8 GSETTINGS_BACKEND=memory \
		NO_AT_BRIDGE=1 GTK_A11Y=none GIO_USE_VFS=local GDK_DEBUG=no-portals XDG_DATA_DIRS=$data \
		${LD_LIBRARY_PATH:+LD_LIBRARY_PATH="$LD_LIBRARY_PATH"} "$@" \
		VIDEO_OUT="$r/out" VIDEO_APP="$here/video-display-app.js" VIDEO_FILE="$t/green.ogv" \
		dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec timeout -k 5 60 "$@"' sh \
		"$shell" --headless --wayland --no-x11 --virtual-monitor 400x800 \
		--automation-script "$here/video-display-shell.js" > "$r/log" 2>&1 || true
	grep -q '^done$' "$r/out" || { echo "  FAIL: $renderer: it did not run:"; cat "$r/out"; tail -n 30 "$r/log"; exit 1; }

	got=$(grep -E '^(video|frame|page|menu|later|app) ' "$r/out" | tr '\n' ',')
	echo "  $renderer: $got"
	good='video green,frame Gdk(GL|Dmabuf)Texture,page blue,menu red,later white,app runs,'
	case $renderer:${EXPECT:-fixed} in
	vulkan:*) want='video green,frame Gdk[A-Za-z]*Texture,page blue,menu red,later white,app runs,' ;;
	*:fixed) want=$good ;;
	*:broken) want='video green,frame Gdk(GL|Dmabuf)Texture,(.*later (green|blue),.*|.*app died,)' ;;
	*) echo "video-display.sh: EXPECT is broken or fixed" >&2; exit 2 ;;
	esac
	echo "$got" | grep -qxE "$want" || { echo "  FAIL: $renderer: expected $want"; fails=$((fails + 1)); }
done
[ $fails -eq 0 ] || exit 1
echo "  ok: as expected (${EXPECT:-fixed})"
