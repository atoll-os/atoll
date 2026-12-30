// The app that is chosen for a role (Settings, Default Apps) has the role's name in the shell: Curlew is "Messenger"
// while it is the app for texts, and "Curlew" again once another one is.
//
// The shell alone shows it: the app grid, the dash, the search, a window's title in the overview, a notification. No
// desktop entry is written or changed, so nothing goes stale when an app is updated or removed, and wherever an app is
// chosen or managed (Default Apps, Open With, Settings' Apps and Notifications, Software) it has its own name, which its
// entry says. The search finds it by both.
//
// - The chosen app is GLib's default for the type Settings sets for the role, whoever installed it, Flatpaks included.
//   It is asked again whenever an app comes or goes or mimeapps.list changes.
// - An app with several roles has the name of the first of them in ROLES. The search finds it by the others too.
// - GNOME's own app for a role keeps its name (Web, Maps, Calendar, Contacts), and while it is installed another app gets
//   that very name, in every language. GNOME's then says who it is from, "GNOME Web", so that there are no two "Web".
// - The other names are Atoll's (N_ below). Without a translation into the session's language the app keeps its own.
// - An entry of the person's own that gives an installed app another name (~/.local/share/applications) wins.
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';

// for xgettext; the part gets the extension's gettext
const N_ = s => s;

// what comes first names an app that has several roles: a phone's own ones, then video before music and pictures, as a
// video player plays sound too, and documents last, which a browser opens as well. type: the one Settings' row asks for,
// or the scheme or type that stands for the role
export const ROLES = [
    {type: 'x-scheme-handler/tel', name: N_('Phone')},
    {type: 'x-scheme-handler/sms', name: N_('Messenger')},
    {type: 'x-scheme-handler/http', name: N_('Web'), gnome: 'org.gnome.Epiphany.desktop'},
    {type: 'x-scheme-handler/mailto', name: N_('Mail')},
    {type: 'text/calendar', name: N_('Calendar'), gnome: 'org.gnome.Calendar.desktop'},
    {type: 'text/vcard', name: N_('Contacts'), gnome: 'org.gnome.Contacts.desktop'},
    {type: 'x-scheme-handler/geo', name: N_('Maps'), gnome: 'org.gnome.Maps.desktop'},
    {type: 'video/x-ogm+ogg', name: N_('Video')},
    {type: 'audio/x-vorbis+ogg', name: N_('Music')},
    {type: 'image/jpeg', name: N_('Pictures')},
    {type: 'application/pdf', name: N_('Documents')},
];

// an app that comes brings several changes
const SETTLE_MS = 200;

function entry(id) {
    try {
        return GioUnix.DesktopAppInfo.new(id);
    } catch {
        return null;            // GJS throws where the constructor returns NULL
    }
}

// The person's own copy of an installed app's entry, with a name they gave it
function namedByHand(info) {
    const own = `${GLib.get_user_data_dir()}/applications/`;
    if (!info.get_filename()?.startsWith(own))
        return false;
    for (const dir of GLib.get_system_data_dirs()) {
        const path = `${dir}/applications/${info.get_id()}`;
        if (!GLib.file_test(path, GLib.FileTest.EXISTS))
            continue;
        const installed = GioUnix.DesktopAppInfo.new_from_filename(path);
        return !!installed && installed.get_name() !== info.get_name();
    }
    return false;
}

// Atoll's name for a role in the session's language, or null
function translator(gettext, language) {
    const known = /^(en|C|POSIX)([_.@]|$)/.test(language) || ROLES.some(({name}) => gettext(name) !== name);
    return name => known ? gettext(name) : null;
}

// {names: Map(id => the name shown instead of its own), roles: Map(id => every name the search finds it by)}
// @installed: the apps' GAppInfos
export function chosenNames({gettext, language, installed}) {
    const translate = translator(gettext, language);
    const names = new Map(), roles = new Map(), own = new Set();
    for (const {type, name, gnome} of ROLES) {
        const info = Gio.AppInfo.get_default_for_type(type, false);
        const id = info?.get_id();
        if (!id || namedByHand(info))
            continue;
        const shown = (gnome && entry(gnome)?.get_name()) ?? translate(name);
        if (!shown)
            continue;
        roles.set(id, [...roles.get(id) ?? [], shown]);
        if (id === gnome)
            own.add(id);
        else if (!names.has(id) && !own.has(id))
            names.set(id, shown);
    }
    const taken = new Set(names.values());
    for (const info of installed) {
        const id = info.get_id();
        if (!names.has(id) && taken.has(info.get_name()) && id.startsWith('org.gnome.') && !namedByHand(info))
            names.set(id, `GNOME ${info.get_name()}`);
    }
    return {names, roles};
}

const words = s => GLib.str_tokenize_and_fold(s, null).flat();

// @groups: what Shell.AppSystem.search() found, best first. The apps whose role's name matches go before it
export function withRoles(groups, query, roles) {
    const terms = words(query);
    if (!terms.length)
        return groups;
    const found = [...roles].filter(([, names]) => names.some(name => {
        const has = words(name);
        return terms.every(term => has.some(word => word.startsWith(term)));
    })).map(([id]) => id);
    return found.length ? [found, ...groups.map(g => g.filter(id => !found.includes(id)))] : groups;
}

export class DefaultNames {
    // App        Shell.App, whose get_name() every part of the shell asks
    // AppSystem  Shell.AppSystem
    // icons      () => the app icons there are now
    // gettext    the extension's
    constructor({App, AppSystem, icons, gettext, language = GLib.get_language_names()[0]}) {
        this._app = App;
        this._appSystem = AppSystem;
        this._icons = icons;
        this._gettext = gettext;
        this._language = language;
        this._names = new Map();
        this._roles = new Map();
        this._timeout = 0;
        const part = this;
        const getName = this._getName = App.prototype.get_name;
        App.prototype.get_name = function () {
            return part._names.get(this.get_id()) ?? getName.call(this);
        };
        const search = this._search = AppSystem.search;
        AppSystem.search = query => withRoles(search.call(AppSystem, query), query, this._roles);
        // it also says that a list of default apps changed
        this._monitor = Gio.AppInfoMonitor.get();
        this._changed = this._monitor.connect('changed', () => {
            this._timeout ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, SETTLE_MS, () => {
                this._timeout = 0;
                this._update();
                return GLib.SOURCE_REMOVE;
            });
        });
        this._update();
    }

    _update() {
        const {names, roles} = chosenNames({
            gettext: this._gettext,
            language: this._language,
            installed: this._appSystem.get_default().get_installed(),
        });
        this._roles = roles;
        const same = names.size === this._names.size && [...names].every(([id, name]) => this._names.get(id) === name);
        if (same)
            return;
        this._names = names;
        this._relabel();
    }

    // an icon asks for its app's name only as it is made
    _relabel() {
        for (const icon of this._icons()) {
            const name = icon.app.get_name();
            if (icon._name === name)
                continue;
            icon._name = name;
            if (icon.icon?.label)
                icon.icon.label.text = name;
            icon.get_parent()?.setLabelText?.(name);    // the dash's
        }
    }

    destroy() {
        this._monitor.disconnect(this._changed);
        if (this._timeout)
            GLib.source_remove(this._timeout);
        this._timeout = 0;
        this._app.prototype.get_name = this._getName;
        this._appSystem.search = this._search;
        this._names = new Map();
        this._relabel();
    }
}

// Every app's icon in the shell's stage, and those in the grid's folders, which are on it only while one is open
export function shellIcons({stage, appDisplay, AppIcon}) {
    const icons = new Set();
    const walk = actor => {
        if (actor instanceof AppIcon)
            icons.add(actor);
        else
            actor.get_children().forEach(walk);
    };
    walk(stage);
    for (const folder of appDisplay?._folderIcons ?? []) {
        for (const icon of folder.view?._items?.values() ?? [])
            icons.add(icon);
    }
    return icons;
}
