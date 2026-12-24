"""updates-notify-test.py PROGRAM LOCALEDIR: what atoll-updates-notify says for a state of atoll-updates, and when"""
import gettext
import importlib.machinery
import importlib.util
import os
import sys
import tempfile

loader = importlib.machinery.SourceFileLoader("notify", sys.argv[1])
notify = importlib.util.module_from_spec(importlib.util.spec_from_loader("notify", loader))
loader.exec_module(notify)
notify._, notify.ngettext = gettext.NullTranslations().gettext, gettext.NullTranslations().ngettext
failed = 0
DAY, NOW, BOOT = 24 * 3600, 1_800_000_000, "this-boot"


def equal(what, found, wanted):
    global failed
    good = found == wanted
    failed += not good
    print(f"  ok: {what}" if good else f"  FAIL: {what}: {found!r}, not {wanted!r}")


def state(security=0, atoll=0, debian=0, **more):
    names = lambda n: [f"p{i}" for i in range(n)]
    return {"waiting": {"security": names(security), "atoll": names(atoll), "debian": names(debian)}, "tracker": True,
            **more}


def ended(result, count=0, **more):
    return state(last={"time": NOW - 5, "result": result, "count": count}, **more)


def after(days, seen=None):
    return {"offered": NOW - days * DAY, **(seen or {})}


choose = notify.choose
READY = "System updates are ready"
equal("nothing is waiting, a message from before goes", choose(state(), {}, NOW, BOOT), "withdraw")
seen = {}
equal("the three groups", choose(state(2, 1, 41), seen, NOW, BOOT),
      (READY, "2 security updates, 1 from Atoll, 41 from Debian.", "install"))
equal("the time and the number are noted", seen, {"offered": NOW, "count": 44})
equal("the same number: nothing new", choose(state(2, 1, 41), seen, NOW, BOOT), None)
equal("some installed another way: the message goes", choose(state(debian=3), seen, NOW, BOOT), "withdraw")
equal("once", choose(state(debian=3), seen, NOW, BOOT), None)
equal("and the rest when its time comes", choose(state(debian=3), seen, NOW + 7 * DAY, BOOT)[0], READY)
seen = after(0, {"count": 9, "last": NOW})
equal("not the one that asks for a restart", choose(ended("done", 9, restart=BOOT, debian=1), seen, NOW, BOOT), None)
with tempfile.NamedTemporaryFile() as status:
    notify.PACKAGES = status.name
    then = os.stat(status.name).st_mtime_ns
    equal("counted since dpkg's last change", choose(state(1, installed=then), {}, NOW, BOOT)[0], READY)
    equal("not counted since: nothing is said yet", choose(state(1, installed=then - 1), {}, NOW, BOOT), None)
    equal("an installation of ours is", choose(state(1, installed=then - 1, installing=True), {}, NOW, BOOT)[0],
          "Installing system updates")
equal("a group with nothing in it is not named", choose(state(debian=3), {}, NOW, BOOT)[1], "3 from Debian.")
equal("what is held back and without its fix is named",
      choose(state(debian=1, held=["a", "b"], unfixed=["b"]), {}, NOW, BOOT)[1],
      "1 from Debian.\n2 packages are held back: their updates do not fit the others yet.\n"
      "1 package stays without its security fix for now.")
equal("what is not downloaded is not called held back", choose(state(debian=1, undownloaded=["a", "b"]), {}, NOW, BOOT)[1],
      "1 from Debian.\n2 more updates are not downloaded yet.")
equal("nothing but such ones: nothing to install", choose(state(undownloaded=["a"]), after(9), NOW, BOOT), "withdraw")
equal("while it looks: nothing, the numbers may be old", choose(state(1, looking=BOOT), {}, NOW, BOOT), None)
equal("Debian alone: not again after six days", choose(state(debian=9), after(6), NOW, BOOT), None)
equal("but after a week", choose(state(debian=9), after(7), NOW, BOOT)[0], READY)
equal("a security fix: the next day", choose(state(security=1), after(0.9), NOW, BOOT)[0], READY)
equal("not the same day", choose(state(security=1), after(0.5), NOW, BOOT), None)
equal("Atoll's: the next day", choose(state(atoll=1), after(0.9), NOW, BOOT)[0], READY)
equal("the tracker is not known, so it might be one: the next day",
      choose(state(debian=1, tracker=False), after(0.9), NOW, BOOT)[0], READY)
equal("a clock that was set back does not silence it", choose(state(debian=1), after(-400), NOW, BOOT)[0], READY)
equal("a week without a look", choose(state(stale=True), {}, NOW, BOOT)[0], "No system updates for a week")
equal("said once", choose(state(stale=True), after(1), NOW, BOOT), None)
equal("while it installs", choose(state(1, installing=True), after(0), NOW, BOOT),
      ("Installing system updates", "No suspend and no shutdown until this is done.", None))

seen = after(0)
equal("done", choose(ended("done", 12), seen, NOW, BOOT), ("System updated", "12 packages were updated.", None))
equal("said once", choose(ended("done", 12), seen, NOW, BOOT), "withdraw")
equal("with a restart", choose(ended("done", 1, restart=BOOT), after(0), NOW, BOOT),
      ("System updated", "1 package was updated.\nRestart to use the new versions.", "restart"))
equal("a restart before this one", choose(ended("done", 1, restart="other"), after(0), NOW, BOOT)[2], None)
equal("the message with the restart stays", choose(ended("done", 1, restart=BOOT), after(0, {"last": NOW}), NOW, BOOT),
      None)
equal("battery: again", choose(ended("battery", 2, debian=3), after(0), NOW, BOOT),
      ("The system update needs more battery",
       "Connect the charger, then install the updates.\n2 packages were updated.", "install"))
equal("a call: again", choose(ended("call", debian=3), after(0), NOW, BOOT),
      ("The system update waits for the end of your call", "Install the updates after it.", "install"))
equal("nothing is waiting any more: no button", choose(ended("stopped", 2), after(0), NOW, BOOT)[2], None)
for result in ("repaired", "stopped", "battery", "call", "busy", "space", "failed", "broken"):
    title, text, _action = choose(ended(result), after(0), NOW, BOOT)
    equal(f"{result} has its words: {title}", bool(title and text), True)

german = gettext.translation("atoll", sys.argv[2], ["de"])
notify._, notify.ngettext = german.gettext, german.ngettext
equal("German", choose(state(1, 2, 3, held=["a"], undownloaded=["b", "c"]), {}, NOW, BOOT),
      ("Systemaktualisierungen stehen bereit",
       "1 Sicherheitsaktualisierung, 2 von Atoll, 3 von Debian.\n"
       "1 Paket wird zurückgehalten: Seine Aktualisierung passt noch nicht zu den anderen.\n"
       "2 weitere Aktualisierungen sind noch nicht heruntergeladen.", "install"))
english = set()
for result in ("done", "repaired", "stopped", "battery", "call", "busy", "space", "failed", "broken"):
    notify._, notify.ngettext = gettext.NullTranslations().gettext, gettext.NullTranslations().ngettext
    before = notify.outcome(ended(result, 2, restart=BOOT, held=["a", "b"], unfixed=["a", "b"]), BOOT)
    notify._, notify.ngettext = german.gettext, german.ngettext
    now = notify.outcome(ended(result, 2, restart=BOOT, held=["a", "b"], unfixed=["a", "b"]), BOOT)
    english |= {before[0]} & {now[0]} | set(before[1].split("\n")) & set(now[1].split("\n"))
equal("every outcome is translated", english, set())
sys.exit(1 if failed else 0)
