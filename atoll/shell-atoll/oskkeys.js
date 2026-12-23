// Tells wordsuggestions.js the keys of GNOME's on-screen keyboard before they type, so that it can type something else
// (a correction, a full stop). The shell has no signal for them: they all go through the keyboard's controller
// (_keyboardController in js/ui/keyboard.js), whose class it does not export, so its functions are laid over on the
// object, and taken off again by removing them. A keyboard made anew has a new controller; it is found as it shows.
//
// @words: typed(str) and deleted(), which return null or {remove, text}, and interrupted().
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const LAID_OVER = ['commit', 'toggleDelete', 'keyvalPress'];

export class OskKeys {
    constructor(words) {
        this._words = words;
        this._controller = null;
        // a backspace that took something back deletes nothing until it is let go
        this._takenBack = false;
        this._visibilityId = Main.keyboard.connect('visibility-changed', () => this._attach());
        this._attach();
    }

    destroy() {
        Main.keyboard.disconnect(this._visibilityId);
        this._detach();
    }

    _attach() {
        const controller = Main.keyboard._keyboard?._keyboardController ?? null;
        if (controller === this._controller)
            return;
        this._detach();
        this._controller = controller;
        if (!controller)
            return;

        const {commit, toggleDelete, keyvalPress} = controller;
        controller.commit = (str, modifiers) => {
            // one key's text, not an emoji's or what was dictated, and not a shortcut
            const direct = Main.inputMethod.currentFocus && !modifiers?.size && !controller._oskCompletionEnabled;
            if (!direct || [...str].length !== 1)
                this._words.interrupted();
            else
                str = this._replace(this._words.typed(str)) ?? str;
            return commit.call(controller, str, modifiers);
        };
        controller.toggleDelete = (enabled, ...args) => {
            if (enabled && this._takenBack)
                return;
            this._takenBack = false;
            // pressed for long it comes twice, as it begins and as it ends
            if (enabled && !controller._deleteEnabled) {
                const text = this._replace(this._words.deleted());
                if (text !== null) {
                    this._takenBack = true;
                    Main.inputMethod.commit(text);
                    return;
                }
            }
            toggleDelete.call(controller, enabled, ...args);
        };
        controller.keyvalPress = (keyval, ...args) => {
            // backspace comes through here as well, from toggleDelete()
            if (!controller._deleteEnabled)
                this._words.interrupted();
            keyvalPress.call(controller, keyval, ...args);
        };
    }

    _detach() {
        for (const name of this._controller ? LAID_OVER : [])
            delete this._controller[name];
        this._controller = null;
        this._takenBack = false;
    }

    // makes room for a replacement, whose text it returns, or null
    _replace(replacement) {
        if (!replacement)
            return null;
        Main.inputMethod.delete_surrounding(-replacement.remove, replacement.remove);
        return replacement.text;
    }
}
