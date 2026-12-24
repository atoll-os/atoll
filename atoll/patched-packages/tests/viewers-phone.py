#!/usr/bin/python3
"""viewers-phone.py: what viewers-phone.sh asks the app in front, through AT-SPI (the names a screen reader says).

  edge         how far right the furthest button, label or entry on the screen reaches, in px, and what it is
  height       the height of the lowest label on the screen, in px
  names        the buttons and entries on the screen, one "NAME<TAB>X Y WIDTH HEIGHT" each
  press NAME   press the button NAME"""
import sys
import gi
gi.require_version('Atspi', '2.0')
from gi.repository import Atspi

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


def widgets():
    desktop = Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(i)
        if app is None or 'portal' in (app.get_name() or ''):
            continue
        for node in on_screen(app):
            if node.get_role_name() not in WIDGETS:
                continue
            box = node.get_extents(Atspi.CoordType.WINDOW)
            if box.width > 0 and box.height > 0:
                yield node, node.get_name() or '', box


def main():
    if sys.argv[1] == 'edge':
        right, name = max(((b.x + b.width, n) for _, n, b in widgets()), default=(0, ''))
        print(right, name)
    elif sys.argv[1] == 'height':
        print(min((b.height for n, _, b in widgets() if n.get_role_name() == 'label'), default=0))
    elif sys.argv[1] == 'names':
        for node, name, box in widgets():
            if node.get_role_name() != 'label':
                print(f'{name}\t{box.x} {box.y} {box.width} {box.height}')
    elif sys.argv[1] == 'press':
        for node, name, _ in widgets():
            if name == sys.argv[2] and node.get_n_actions() > 0:
                node.do_action(0)
                return 0
        print(f'no button "{sys.argv[2]}"', file=sys.stderr)
        return 1
    return 0


sys.exit(main())
