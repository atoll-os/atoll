#!/bin/sh
# issue.sh REPORT [TITLE]: the one issue of that title (by default the one about security fixes Atoll's builds lack), kept
# as REPORT (watch's) says: opened, brought up to date with a comment that says so, or closed when REPORT is empty.
# Nothing changed: nothing is written.
# gh takes the repository and the token from GH_REPO and GH_TOKEN. Only an issue the workflow opened itself counts.
set -eu
[ -f "${1:?usage: issue.sh REPORT [TITLE]}" ] || { echo "no report $1" >&2; exit 1; }
report=$1
title=${2:-"Security fixes of Debian's that Atoll's builds lack"}

open=$(gh issue list --state open --author app/github-actions --limit 100 --json number,title \
	--jq "[.[] | select(.title == \"$title\") | .number][0] // empty")
if [ ! -s "$report" ]; then
	[ -n "$open" ] || { echo "nothing missing, no issue open"; exit 0; }
	gh issue close "$open" --comment "Nothing is missing any more."
elif [ -z "$open" ]; then
	gh issue create --title "$title" --body-file "$report"
elif [ "$(gh issue view "$open" --json body --jq .body | tr -d '\r')" = "$(cat "$report")" ]; then
	echo "#$open is up to date"
else
	gh issue edit "$open" --body-file "$report"
	gh issue comment "$open" --body "The list above has changed."
fi
