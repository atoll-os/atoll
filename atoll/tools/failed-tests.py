#!/usr/bin/env python3
"""failed-tests.py TESTLOG: what the tests that failed wrote, from meson's testlog.json (the last 80 lines of each)"""
import json
import sys

for line in open(sys.argv[1], encoding="utf-8", errors="replace"):
    test = json.loads(line)
    if test["result"] in ("OK", "SKIP", "EXPECTEDFAIL"):
        continue
    print(f"--- {test['name']}: {test['result']}, exit status {test['returncode']}, {test['duration']:.1f} s")
    for name in "stdout", "stderr":
        text = (test.get(name) or "").splitlines()
        if text:
            print(f"--- {name}, the last {min(80, len(text))} of {len(text)} lines", *text[-80:], sep="\n")
