# the modules that the device package's preinst kept, back to their place. Only what is missing there, so it can run again
# after a cut at any point
back() {
	for d in /usr/lib/modules/.atoll-kept-*; do
		[ -d "$d" ] || continue
		k=${d##*/.atoll-kept-}
		mkdir -p "/usr/lib/modules/$k"
		(cd "$d" && find . -type d -exec mkdir -p "/usr/lib/modules/$k/{}" \; &&
			find . ! -type d -exec sh -c 'for f; do [ -e "$0/$f" ] || ln "$f" "$0/$f"; done' "/usr/lib/modules/$k" {} +)
		depmod -a "$k" || true
		sync
		rm -rf "$d"
		echo "kept the modules of $k, which no package has"
	done
}
