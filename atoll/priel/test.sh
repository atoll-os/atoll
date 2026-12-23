#!/bin/sh
# test.sh DEBDIR: the Priel packages of DEBDIR (build.sh's OUTDIR) work when installed. Runs as root INSIDE a fresh
# debian:sid container, which it changes (it installs packages). Checks, in this order:
#   1. libpriel-0-0 and gir1.2-priel-0 alone are enough for GJS to load Priel and show a widget (on Xvfb)
#   2. libpriel-0-dev alone brings what a C program needs to build against priel-0 with pkg-config, and it runs
#   3. with valac added, `valac --pkg priel-0` alone builds a Vala program, and it runs
#   4. every package has the copyright file
set -eu

[ "$(id -u)" = 0 ] || { echo "test.sh: run as root, in a fresh debian:sid container" >&2; exit 1; }
debs=$(cd "${1:?usage: test.sh DEBDIR}" && pwd)
arch=$(dpkg --print-architecture)
one() { # PACKAGE: its one .deb in DEBDIR
	set -- "$debs/$1"_*_"$arch.deb"
	[ $# = 1 ] && [ -f "$1" ] || { echo "test.sh: not one $1 deb in $debs" >&2; exit 1; }
	echo "$1"
}
lib=$(one libpriel-0-0)
gir=$(one gir1.2-priel-0)
dev=$(one libpriel-0-dev)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
# the test's own tools, none of which is a dependency of Priel
apt-get install -y -qq --no-install-recommends gjs xvfb xauth > /dev/null
# a session without a GPU or a11y bus
export GDK_BACKEND=x11 GSK_RENDERER=cairo GTK_A11Y=none LC_ALL=C.UTF-8

apt-get install -y -qq --no-install-recommends "$lib" "$gir" > /dev/null
cat > "$T/widget.js" <<'JS'
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import Adw from "gi://Adw?version=1";
import Priel from "gi://Priel?version=0";

Adw.init();
const chip = new Priel.FilterChip({ label: "Unread" });
const window = new Gtk.Window({ child: chip });
window.present();
const loop = new GLib.MainLoop(null, false);
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => (loop.quit(), GLib.SOURCE_REMOVE));
loop.run();
const [, width] = chip.measure(Gtk.Orientation.HORIZONTAL, -1);
if (!chip.get_mapped() || width <= 0 || chip.label !== "Unread")
    throw new Error(`Priel.FilterChip: mapped ${chip.get_mapped()}, width ${width}, label ${chip.label}`);
print(`test.sh: GJS: Priel ${Priel.VERSION_S}, FilterChip mapped, ${width} px wide`);
JS
# G_DEBUG: a warning from GTK or Priel (a stylesheet that does not parse) fails the test
G_DEBUG=fatal-warnings xvfb-run -a gjs -m "$T/widget.js"

apt-get install -y -qq --no-install-recommends "$dev" gcc libc6-dev pkgconf > /dev/null
cat > "$T/widget.c" <<'C'
#include <priel.h>

int
main (void)
{
  gtk_init ();
  GtkWidget *chip = g_object_ref_sink (priel_filter_chip_new ("Unread"));
  g_assert_true (PRIEL_IS_FILTER_CHIP (chip));
  g_assert_cmpstr (priel_filter_chip_get_label (PRIEL_FILTER_CHIP (chip)), ==, "Unread");
  g_print ("test.sh: C: built with pkg-config priel-0, FilterChip constructs\n");
  g_object_unref (chip);
  return 0;
}
C
# shellcheck disable=SC2046 # the flags are words
gcc -Wall -Werror -o "$T/widget" "$T/widget.c" $(pkgconf --cflags --libs priel-0)
G_DEBUG=fatal-warnings xvfb-run -a "$T/widget"

apt-get install -y -qq --no-install-recommends valac > /dev/null
cat > "$T/widget.vala" <<'VALA'
int main () {
  Gtk.init ();
  var chip = new Priel.FilterChip ("Unread");
  assert (chip.label == "Unread");
  // Gtk and Adw without a --pkg of their own: priel-0.deps names them
  var bin = new Priel.SwipeBin ();
  bin.child = chip;
  bin.end_action = new Priel.SwipeAction ();
  assert (bin.child == chip && Adw.get_major_version () == 1);
  print ("test.sh: Vala: built with valac --pkg priel-0, SwipeBin holds a FilterChip\n");
  return 0;
}
VALA
valac -o "$T/widget-vala" --pkg priel-0 "$T/widget.vala"
G_DEBUG=fatal-warnings xvfb-run -a "$T/widget-vala"

for p in libpriel-0-0 gir1.2-priel-0 libpriel-0-dev; do
	grep -q 'LGPL-2.1' "/usr/share/doc/$p/copyright" || { echo "test.sh: $p: no copyright file" >&2; exit 1; }
done
echo "test.sh: ok"
