# own-build.sh, sourced by system.sh and check-image.sh:
# own_build FOUND WANT: FOUND is WANT or newer, and a build of the same kind as WANT (Atoll's +atollN, the 6T's +fajitaN,
# GNOME Software's +nextN): Debian's newer version is not one, it would lack what Atoll's has
own_build() {
	dpkg --compare-versions "${1:-0}" ge "$2" || return 1
	for kind in +atoll +fajita +next; do
		case $2 in *"$kind"[0-9]*) case $1 in *"$kind"[0-9]*) ;; *) return 1 ;; esac ;; esac
	done
}
