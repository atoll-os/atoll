#!/bin/sh
# shade-geometry.sh: shell-atoll/shademorph.js, where the shade's items stand between collapsed and expanded
# (shade-geometry.js: the maths on gjs alone, no shell).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(gjs -m "$here/shade-geometry.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
echo "all ok"
