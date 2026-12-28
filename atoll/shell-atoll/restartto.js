// A restart into something other than this system, as an item in the power menu of GNOME Shell Mobile's quick settings:
// the bootloader (bootloader.js), the Android beside Atoll (android.js). It asks first, in a dialog like GNOME's own
// restart, then does what `systemctl reboot --reboot-argument=MODE` does: logind's SetRebootParameter(MODE) and Reboot.
// The kernel's reboot-mode driver turns the parameter into the mode the bootloader reads at the next start.
// Debian's polkit policy lets the active session do both without asking (org.freedesktop.login1.set-reboot-parameter
// and .reboot, allow_active yes), so the package ships no rule; the item is shown only where GNOME's own Restart is.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Dialog from 'resource:///org/gnome/shell/ui/dialog.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');

const MAX_TRIES = 50;

// the items in the menu, each with its rank
const placed = new Map();

function logind(method, signature, args) {
    return Gio.DBus.system.call('org.freedesktop.login1', '/org/freedesktop/login1',
        'org.freedesktop.login1.Manager', method, new GLib.Variant(signature, args), null,
        Gio.DBusCallFlags.NONE, -1, null);
}

export class RestartTo {
    // gettext: the extension's. mode: the reboot parameter; without one there is no item. label, title and
    // description are the item's and the dialog's words, translated. rank: its place among these items, the lowest on
    // top (parts that wait for the menu find it in any order, seen on the Mi 10T Pro 2026-12-28). systemActions is
    // the shell's; a test passes its own
    constructor({gettext, mode, label, title, description, rank, systemActions = SystemActions.getDefault()}) {
        this._ = gettext;
        this._mode = mode;
        this._label = label;
        this._title = title;
        this._description = description;
        this._rank = rank;
        this._systemActions = systemActions;
        this._dialog = null;
        this._item = null;
        this._notifyId = 0;
        this._retryId = 0;
        this._tries = 0;
        if (mode)
            this._attach();
    }

    // The quick settings build their indicators after asynchronous imports, so the menu may not exist yet at enable()
    // Gives up after 50 tries (10 s): another session mode or a shell that renames the item has no such menu.
    _attach() {
        this._retryId = 0;
        const menu = Main.panel.statusArea.quickSettings?._system?._systemItem?.menu;
        if (!menu) {
            if (++this._tries >= MAX_TRIES) {
                console.warn(`Atoll: no power menu for the restart to ${this._mode}`);
                return;
            }
            this._retryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
                this._attach();
                return GLib.SOURCE_REMOVE;
            });
            return;
        }
        this._item = menu.addAction(this._label, () => {
            Main.panel.closeQuickSettings();
            this._confirm();
        });
        // with the other power choices, above the separator that sets the session's own apart
        const next = menu._getMenuItems().findIndex(i => placed.get(i) > this._rank ||
            i instanceof PopupMenu.PopupSeparatorMenuItem);
        if (next >= 0)
            menu.moveMenuItem(this._item, next);
        placed.set(this._item, this._rank);
        const sync = () => (this._item.visible = this._systemActions.can_restart);
        this._notifyId = this._systemActions.connect('notify::can-restart', sync);
        sync();
    }

    get item() {
        return this._item;
    }

    get dialog() {
        return this._dialog;
    }

    _confirm() {
        if (this._dialog)
            return;
        const dialog = new ModalDialog.ModalDialog({destroyOnClose: true});
        dialog.contentLayout.add_child(new Dialog.MessageDialogContent({
            title: this._title,
            description: this._description,
        }));
        dialog.addButton({label: this._('Cancel'), action: () => dialog.close(), key: Clutter.KEY_Escape});
        dialog.addButton({
            label: this._('Restart'),
            default: true,
            action: () => {
                dialog.close();
                this._restart().catch(logError);
            },
        });
        dialog.connect('closed', () => {
            if (this._dialog === dialog)
                this._dialog = null;
        });
        this._dialog = dialog;
        dialog.open();
    }

    async _restart() {
        try {
            await logind('SetRebootParameter', '(s)', [this._mode]);
            await logind('Reboot', '(b)', [false]);
        } catch (e) {
            // a parameter left set would send the next, ordinary restart there as well
            await logind('SetRebootParameter', '(s)', ['']).catch(() => {});
            Main.notifyError(this._('Could not restart'), e.message);
        }
    }

    destroy() {
        if (this._retryId)
            GLib.source_remove(this._retryId);
        this._retryId = 0;
        if (this._notifyId)
            this._systemActions.disconnect(this._notifyId);
        this._notifyId = 0;
        this._dialog?.close();
        this._dialog = null;
        placed.delete(this._item);
        this._item?.destroy();
        this._item = null;
    }
}
