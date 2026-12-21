// A button of the quick settings' shade (#115) that looks like the shell's own (the round icon buttons of the system row,
// 38 px) and takes a touch on 44 px: the button itself is transparent and holds the look as its child.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

const TOUCH_SIZE = 44;
const LOOK_SIZE = 38;

// @iconName for a round button or @label for a pill; @edge 'start' or 'end': the side of the shade the look is flush with
// (the touch area is wider on the other side only, so the look keeps to the shade's margin)
export function touchButton({iconName = null, label = null, accessibleName = label, edge = 'end'}) {
    const look = iconName
        ? new St.Bin({style_class: 'icon-button', child: new St.Icon({icon_name: iconName})})
        : new St.Bin({
            style_class: 'button',
            style: `border-radius: 999px; padding: 0 18px; min-height: ${LOOK_SIZE}px;`,
            child: new St.Label({text: label, y_align: Clutter.ActorAlign.CENTER}),
        });
    // it takes no events of its own, which the theme would draw as a button that is off
    look.remove_style_pseudo_class('insensitive');
    const button = new St.Button({can_focus: true, accessible_name: accessibleName, child: look,
        y_align: Clutter.ActorAlign.CENTER});
    const extra = TOUCH_SIZE - LOOK_SIZE;
    const flushRight = (edge === 'end') !== (button.text_direction === Clutter.TextDirection.RTL);
    button.style = `padding: ${extra / 2}px ${flushRight ? 0 : extra}px ${extra / 2}px ${flushRight ? extra : 0}px;`;

    // the states the theme draws are the button's, on the look
    const state = (name, on) => {
        if (on)
            look.add_style_pseudo_class(name);
        else
            look.remove_style_pseudo_class(name);
    };
    button.connect('notify::hover', () => state('hover', button.hover));
    button.connect('notify::pressed', () => state('active', button.pressed));
    button.connect('key-focus-in', () => state('focus', true));
    button.connect('key-focus-out', () => state('focus', false));
    return button;
}
