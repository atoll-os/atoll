"""updates-run.py PROGRAM [ARG...]: atoll-updates or atoll-updates-notify with the test's paths in place of the phone's.

The programs themselves have no hook for a test: this loads one as a module, sets its constants from ATOLL_T_NAME=VALUE
(a number stays one) and calls it.
"""
import importlib.machinery
import importlib.util
import os
import sys

sys.dont_write_bytecode = True
loader = importlib.machinery.SourceFileLoader("program", sys.argv[1])
program = importlib.util.module_from_spec(importlib.util.spec_from_loader("program", loader))
loader.exec_module(program)
for key, value in os.environ.items():
    if key.startswith("ATOLL_T_"):
        name = key[len("ATOLL_T_"):]
        assert hasattr(program, name), name
        setattr(program, name, int(value) if value.isdigit() else value)
if hasattr(program, "SystemUpdate"):
    sys.exit(program.SystemUpdate().run(sys.argv[1:]))
program.main(sys.argv[2:])
