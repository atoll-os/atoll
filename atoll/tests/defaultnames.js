// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// defaultnames.sh's automation script, inside a GNOME Shell started with --mode=atoll.
//   A  as the session starts: Curlew is "Messenger" in the grid and to the rest of the shell, and its entry says Curlew
//   B  the search finds it by its own name, by the role's, and by the name of a role that does not name it
//   C  another app chosen, a Flatpak: it is "Messenger" and Curlew is Curlew again, in the icons that are there
//   D  one app for video and music: "Video"; another one chosen for music: that is "Musik"
//   E  GNOME's own app keeps its name; another one chosen: that has GNOME's name for it, and GNOME's says it is GNOME's
//   F  an entry of the person's own with another name stays; an app that is removed gives its name back
//   G  an app that comes and is not chosen: no icon is written again
//   H  the extension off: every app has its own name
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {AppIcon, AppSearchProvider} from 'resource:///org/gnome/shell/ui/appDisplay.js';

const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, detail);
    if (!ok)
        failures++;
}
const sleep = ms => new Promise(resolve => GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, ms, resolve));
async function until(test, ms = 5000) {
    const end = Date.now() + ms;
    while (!test() && Date.now() < end)
        await sleep(50);
    return test();
}
const CURLEW = 'eu.jumplink.curlew', CHATTY = 'sm.puri.Chatty', PLAYER = 'org.example.Player', TUNES = 'org.example.Tunes';
const WEB = 'org.gnome.Epiphany', FOX = 'org.example.Fox', POST = 'org.example.Post';
const app = id => Shell.AppSystem.get_default().lookup_app(`${id}.desktop`);
const name = id => app(id)?.get_name();
const grid = () => Main.overview._overview.controls.appDisplay;
const icon = id => grid()._items.get(`${id}.desktop`);
const label = id => icon(id)?.icon.label.text;
// as Settings chooses, in a process of its own
const choose = (id, ...types) => types.forEach(type =>
    GLib.spawn_command_line_sync(`gio mime ${type} ${id}.desktop`));
const provider = new AppSearchProvider();
const search = async word => (await provider.getInitialResultSet([word], null)).map(id => id.replace(/\.desktop$/, ''));

async function test() {
    const extension = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
    await until(() => extension()?._started, 30000);
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && icon(CURLEW), 30000);

    // A
    check('A the app for texts is "Messenger"', name(CURLEW) === 'Messenger' && label(CURLEW) === 'Messenger',
        `${name(CURLEW)} ${label(CURLEW)}`);
    check('A its entry says its own name', app(CURLEW).app_info.get_name() === 'Curlew');
    check('A an app that is not chosen has its own', name(CHATTY) === 'Chatty' && label(CHATTY) === 'Chatty',
        `${name(CHATTY)} ${label(CHATTY)}`);

    // B
    await until(() => provider._parentalControlsManager.initialized);
    for (const word of ['curlew', 'Messen']) {
        const found = await search(word);
        check(`B "${word}" finds it, once`, found[0] === CURLEW && found.filter(id => id === CURLEW).length === 1,
            found.join(' '));
    }
    const music = await search('musik');
    check('B the app for video and music is found by "Musik"', music[0] === PLAYER, music.join(' '));
    const metas = await provider.getResultMetas([`${CURLEW}.desktop`]);
    check('B a result says "Messenger"', metas[0].name === 'Messenger', metas[0].name);

    // C
    const curlewsIcon = icon(CURLEW);
    choose(CHATTY, 'x-scheme-handler/sms');
    check('C a Flatpak chosen: it is "Messenger"', await until(() => label(CHATTY) === 'Messenger') &&
        name(CHATTY) === 'Messenger', `${name(CHATTY)} ${label(CHATTY)}`);
    check('C and Curlew is Curlew, in the same icon', name(CURLEW) === 'Curlew' && label(CURLEW) === 'Curlew' &&
        icon(CURLEW) === curlewsIcon && curlewsIcon.name === 'Curlew', `${name(CURLEW)} ${label(CURLEW)}`);
    const later = await search('messenger');
    check('C "Messenger" finds the new one alone', later.includes(CHATTY) && !later.includes(CURLEW), later.join(' '));

    // D
    check('D one app for video and music: "Video"', name(PLAYER) === 'Video' && name(TUNES) === 'Tunes',
        `${name(PLAYER)} ${name(TUNES)}`);
    choose(TUNES, 'audio/x-vorbis+ogg');
    check('D another one for music: "Musik"', await until(() => label(TUNES) === 'Musik') && label(PLAYER) === 'Video',
        `${label(TUNES)} ${label(PLAYER)}`);

    // E
    check('E GNOME\'s own app keeps its name, also with another role', label(WEB) === 'Netz' && label(FOX) === 'Fox',
        `${label(WEB)} ${label(FOX)}`);
    choose(FOX, 'x-scheme-handler/http');
    check('E another one for the web has that name, and GNOME\'s says who it is from',
        await until(() => label(FOX) === 'Netz') && label(WEB) === 'Dokumente', `${label(FOX)} ${label(WEB)}`);
    choose(FOX, 'application/pdf');
    check('E and without a role', await until(() => label(WEB) === 'GNOME Netz') && label(FOX) === 'Netz',
        `${label(FOX)} ${label(WEB)}`);

    // F
    check('F the person\'s own name for the app for mail stays', name(POST) === 'Brief', name(POST));
    const data = GLib.get_user_data_dir();
    Gio.File.new_for_path(`${data}/flatpak/exports/share/applications/${CHATTY}.desktop`)
        .move(Gio.File.new_for_path(`${data}/chatty.away`), 0, null, null);
    check('F the chosen app removed: the next one is "Messenger"', await until(() => label(CURLEW) === 'Messenger'),
        label(CURLEW));
    Gio.File.new_for_path(`${data}/chatty.away`)
        .move(Gio.File.new_for_path(`${data}/flatpak/exports/share/applications/${CHATTY}.desktop`), 0, null, null);
    check('F and installed again', await until(() => label(CHATTY) === 'Messenger' && label(CURLEW) === 'Curlew'),
        `${label(CHATTY)} ${label(CURLEW)}`);

    // G
    let written = 0;
    const ids = [...grid()._items.values()].filter(i => i instanceof AppIcon)
        .map(i => [i.icon.label, i.icon.label.connect('notify::text', () => written++)]);
    GLib.file_set_contents(`${data}/applications/late.desktop`, '[Desktop Entry]\nType=Application\nName=Late\nExec=true\n');
    // GNOME Shell reads the apps again five seconds after the last change (DEFAULT_TIMEOUT_SECONDS in shell-app-cache.c),
    // on whole seconds: here it took up to six
    check('G an app comes', await until(() => icon('late'), 20000));
    await sleep(600);
    check('G and no other icon changes', written === 0, `${written}`);
    ids.forEach(([l, id]) => l.disconnect(id));

    // how long the shell waits for it
    const part = extension()._parts[extension()._running.indexOf('defaultnames')];
    const from = GLib.get_monotonic_time();
    part._update();
    say(`LOG asked again in ${((GLib.get_monotonic_time() - from) / 1000).toFixed(1)} ms`);

    // H
    await Main.extensionManager.disableExtension('shell@atoll');
    await until(() => label(CHATTY) === 'Chatty');
    check('H off: every app has its own name', label(CHATTY) === 'Chatty' && name(CHATTY) === 'Chatty' &&
        label(TUNES) === 'Tunes' && label(WEB) === 'Netz' && !(await search('messenger')).includes(CHATTY),
    `${label(CHATTY)} ${label(TUNES)} ${label(WEB)}`);
}

let started = false;
export async function run() {
    if (started)
        return;
    started = true;
    try {
        await test();
    } catch (e) {
        logError(e);
        failures++;
    }
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
export function init() {
    if (!Main.layoutManager._startingUp)
        GLib.idle_add_once(GLib.PRIORITY_DEFAULT, () => run());
    GLib.timeout_add_seconds_once(GLib.PRIORITY_DEFAULT, 100, () => {
        say('FAIL', 'timed out');
        Meta.exit(Meta.ExitCode.ERROR);
    });
}
