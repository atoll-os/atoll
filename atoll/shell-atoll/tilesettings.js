// The page of GNOME Settings that belongs to a tile of the quick settings: shadecollapse.js opens it on a long press.
//
// The tile's own entry for Settings comes first, where its menu has one that shows (Wi-Fi, Bluetooth, mobile data, VPN):
// the shell knows best which page is right, for a modem it depends on the modem. The other tiles have a page here by id. A
// tile in neither, as the flashlight, has no page.
//
// Never over the lock screen, as the shell's own entries for Settings, which are not there while allowSettings is off.
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {openSettingsPage} from './hotspottoggle.js';
import {tileIdOf} from './shadetiles.js';

const SETTINGS = 'org.gnome.Settings.desktop';

// [page, its sub page], as our gnome-control-center names them (shell/cc-panel-loader.c, and the pages' tags). The switch
// for airplane mode is on the Wi-Fi page there, and nowhere on the Network page.
export const TILE_PAGES = {
    'airplane-mode': ['wifi'],
    'auto-rotate': ['display'],
    'night-light': ['display', 'night-light'],
    'dark-style': ['background'],
    'power-mode': ['power'],
    'do-not-disturb': ['notifications'],
    'atoll.stay-awake': ['power'],
    'atoll.location': ['privacy', 'location'],
    'atoll.hotspot': ['wifi'],
};

// the app behind the first entry for Settings that shows in TILE's menu, or null
function ownPage(tile) {
    const actions = tile.menu?._settingsActions ?? {};
    const file = Object.keys(actions).find(f => actions[f].visible);
    return file ? Shell.AppSystem.get_default().lookup_app(file) : null;
}

// What opens TILE's page and closes the shade, or null: no page, no Settings, or the screen is locked
export function tileSettings(tile) {
    if (!Main.sessionMode.allowSettings || Main.screenShield?.locked)
        return null;
    const app = ownPage(tile);
    if (app) {
        return () => {
            Main.overview.hide();
            Main.panel.closeQuickSettings();
            app.activate();
        };
    }
    const page = TILE_PAGES[tileIdOf(tile)];
    if (!page || !Shell.AppSystem.get_default().lookup_app(SETTINGS))
        return null;
    return () => {
        Main.overview.hide();
        openSettingsPage(...page);
    };
}
