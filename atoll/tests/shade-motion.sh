#!/bin/sh
# shade-motion.sh: shell-atoll/shademotion.js, the spring and the slot rules of the shade's edit mode (shade-motion.js: the
# maths on gjs alone, no shell).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$(gjs -m "$here/shade-motion.js" 2>&1) || { echo "$out"; echo "failed"; exit 1; }
echo "$out"
echo "all ok"
