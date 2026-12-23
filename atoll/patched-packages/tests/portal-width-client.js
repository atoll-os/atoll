// portal-width-client.js DIALOG: asks the GNOME portal backend for a dialog, as xdg-desktop-portal would for an app
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const APP = 'org.example.One';
const path = kind => `/org/freedesktop/portal/desktop/${kind}/t/${kind[0]}${GLib.random_int()}`;
const session = path('session');
const s = v => new GLib.Variant('s', v);
const u = v => new GLib.Variant('u', v);

function call(iface, method, signature, args) {
    return Gio.DBus.session.call_sync('org.freedesktop.impl.portal.desktop.gnome', '/org/freedesktop/portal/desktop',
        `org.freedesktop.impl.portal.${iface}`, method, new GLib.Variant(signature, args), null,
        Gio.DBusCallFlags.NONE, 60000, null);
}

const openWith = (apps, options) => call('AppChooser', 'ChooseApplication', '(ossasa{sv})',
    [path('request'), APP, '', apps, options]);
const sources = {types: u(3), persist_mode: u(2)};

const dialogs = {
    'open-with': () => openWith(['org.example.One', 'org.example.Two'],
        {uri: s('tel:+4940555001'), content_type: s('x-scheme-handler/tel')}),
    'no-app': () => openWith([], {filename: s('Minutes.xyz'), content_type: s('application/x-xyz')}),
    'screenshot': () => call('Screenshot', 'Screenshot', '(ossa{sv})',
        [path('request'), APP, '', {interactive: new GLib.Variant('b', false)}]),
    'background': () => {
        const file = GLib.build_filenamev([GLib.get_home_dir(), 'picture.png']);
        GLib.file_set_contents(file, GLib.base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='));
        call('Wallpaper', 'SetWallpaperURI', '(osssa{sv})',
            [path('request'), APP, '', `file://${file}`, {'show-preview': new GLib.Variant('b', true)}]);
    },
    'share-screen': () => {
        call('ScreenCast', 'CreateSession', '(oosa{sv})', [path('request'), session, APP, {}]);
        call('ScreenCast', 'SelectSources', '(oosa{sv})', [path('request'), session, APP, sources]);
        call('ScreenCast', 'Start', '(oossa{sv})', [path('request'), session, APP, '', {}]);
    },
    'remote-desktop': () => {
        call('RemoteDesktop', 'CreateSession', '(oosa{sv})', [path('request'), session, APP, {}]);
        call('ScreenCast', 'SelectSources', '(oosa{sv})', [path('request'), session, APP, sources]);
        call('RemoteDesktop', 'SelectDevices', '(oosa{sv})', [path('request'), session, APP, {types: u(7), persist_mode: u(2)}]);
        call('RemoteDesktop', 'Start', '(oossa{sv})', [path('request'), session, APP, '', {}]);
    },
    'input': () => call('InputCapture', 'CreateSession', '(oossa{sv})',
        [path('request'), session, APP, '', {capabilities: u(7)}]),
    'usb': () => call('Usb', 'AcquireDevices', '(ossa(sa{sv}a{sv})a{sv})', [path('request'), '', APP, [['device',
        {properties: new GLib.Variant('a{sv}', {ID_MODEL_FROM_DATABASE: s('USB measuring instrument'), ID_VENDOR_FROM_DATABASE: s('Example Ltd')})},
        {}]], {}]),
};

dialogs[ARGV[0]]();
