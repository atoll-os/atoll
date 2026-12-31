#!/usr/bin/python3
"""viewers-phone.py: what viewers-phone.sh asks the app in front, through AT-SPI (the names a screen reader says).
What waits looks again and again until it has its answer. It gives up after $LIMIT seconds (60) and ends with 3.
With $WINDOW it looks only at windows with that in their title, wherever they are.

  look         wait until nothing on the screen has moved for half a second, then say what is there. First line: how
               far right the furthest button, label or entry reaches, in px, and what it is. Second line: the height of
               the lowest label. Then the buttons and entries, one "NAME<TAB>X Y WIDTH HEIGHT" each
  names        those buttons and entries at once, without waiting
  shown NAME   wait until the button or entry NAME is on the screen
  usable NAME  wait until it is there and can be pressed: an app may show a button long before it is of use
  gone NAME    wait until it is not
  opened       wait for a menu, and say which: "sheet" (rows of a list) or "popover" (GTK's own menu)
  press NAME   press the button NAME
  entries      the rows of the menu sheet on the screen, one "NAME<TAB>X Y WIDTH HEIGHT<TAB>on|off" each,
               off if it cannot be used
  row ACTION   do ACTION in the first row that has it
  rows ACTION N  wait until N rows have it, and say how many have"""
import os
import sys
import time
import gi
gi.require_version('Atspi', '2.0')
from gi.repository import Atspi, GLib

WINDOW = os.environ.get('WINDOW')
WIDGETS = ('button', 'toggle button', 'menu button', 'entry', 'text', 'label', 'spin button')


def on_screen(node, depth=0):
    states = node.get_state_set()
    if depth > 1 and not (states.contains(Atspi.StateType.SHOWING) and states.contains(Atspi.StateType.VISIBLE)):
        return
    yield node
    for i in range(min(node.get_child_count(), 300)):
        child = node.get_child_at_index(i)
        if child is not None:
            yield from on_screen(child, depth + 1)


def windows(app):
    """the windows of APP whose title has $WINDOW in it"""
    all_of_them = (app.get_child_at_index(i) for i in range(app.get_child_count()))
    return [w for w in all_of_them if w is not None and WINDOW in (w.get_name() or '')]


def widgets(roles=WIDGETS):
    desktop = Atspi.get_desktop(0)
    # who looks twice must not see what it remembers from the first time
    desktop.clear_cache()
    for i in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(i)
        if app is None or 'portal' in (app.get_name() or ''):
            continue
        for node in on_screen(app) if not WINDOW else (n for w in windows(app) for n in on_screen(w)):
            if node.get_role_name() not in roles:
                continue
            box = node.get_extents(Atspi.CoordType.WINDOW)
            if box.width > 0 and box.height > 0:
                yield node, node.get_name() or '', box


def buttons():
    return [(name, box.x, box.y, box.width, box.height) for node, name, box in widgets() if node.get_role_name() != 'label']


def everything():
    return [(node.get_role_name(), name, box.x, box.y, box.width, box.height)
            for node, name, box in widgets(WIDGETS + ('list item', 'menu item'))]


def rows(action):
    found = {}
    for node, _, box in widgets(('list item',)):
        actions = [node.get_action_name(i) for i in range(node.get_n_actions())]
        if action in actions:
            # one row can be in the tree twice
            found.setdefault(box.y, (node, actions.index(action)))
    return found


def menu():
    roles = {node.get_role_name() for node, _, _ in widgets(('list item', 'menu item'))}
    return 'popover' if 'menu item' in roles else 'sheet' if roles else None


def wait(answer):
    """The first ANSWER() that says something. An app that comes, goes or is busy while it is asked is asked again."""
    end = time.monotonic() + float(os.environ.get('LIMIT', 60))
    while True:
        try:
            got = answer()
        except GLib.Error:
            got = None
        if got:
            return got
        if time.monotonic() > end:
            print(f'waited in vain: {" ".join(sys.argv[1:])}', file=sys.stderr)
            sys.exit(3)
        time.sleep(0.1)


def still():
    """everything(), once it has been the same for half a second"""
    last, since = None, 0

    def answer():
        nonlocal last, since
        now = everything()
        if not now or now != last:
            last, since = now, time.monotonic()
        return now if time.monotonic() - since >= 0.5 else None
    return wait(answer)


def main():
    what, *args = sys.argv[1:]
    if what == 'look':
        seen = [w for w in still() if w[0] in WIDGETS]
        print(*max(((x + width, name) for _, name, x, _, width, _ in seen), default=(0, '')))
        print(min((height for role, *_, height in seen if role == 'label'), default=0))
        for role, name, *box in seen:
            if role != 'label':
                print(name, ' '.join(map(str, box)), sep='\t')
    elif what == 'names':
        for name, *box in buttons():
            print(name, ' '.join(map(str, box)), sep='\t')
    elif what == 'shown':
        wait(lambda: any(b[0] == args[0] for b in buttons()))
    elif what == 'usable':
        wait(lambda: any(name == args[0] and node.get_state_set().contains(Atspi.StateType.SENSITIVE)
                         for node, name, _ in widgets()))
    elif what == 'gone':
        wait(lambda: all(b[0] != args[0] for b in buttons()))
    elif what == 'opened':
        print(wait(menu))
    elif what == 'press':
        for node, name, _ in widgets():
            if name == args[0] and node.get_n_actions() > 0:
                node.do_action(0)
                return 0
        print(f'no button "{args[0]}"', file=sys.stderr)
        return 1
    elif what == 'entries':
        for node, name, box in widgets(('list item',)):
            state = 'on' if node.get_state_set().contains(Atspi.StateType.SENSITIVE) else 'off'
            print(f'{name}\t{box.x} {box.y} {box.width} {box.height}\t{state}')
    elif what == 'rows':
        try:
            wait(lambda: len(rows(args[0])) == int(args[1]))
        finally:
            print(len(rows(args[0])))
    elif what == 'row':
        found = rows(args[0])
        if not found:
            return 1
        node, action = found[min(found)]
        node.do_action(action)
    else:
        print(f'viewers-phone.py: what is "{what}"?', file=sys.stderr)
        return 2
    return 0


sys.exit(main())
