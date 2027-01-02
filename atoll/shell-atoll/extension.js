// Atoll's shell extension: GNOME Shell Mobile keeps its own UI, and this extension adds the phone's functions. Many
// come from VibeOS's extension, without its look: each file says where it is from. VibeOS's own extension
// (shell@vibeos) is never enabled together with this one: both patch the same things in the shell.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as InputSources from 'resource:///org/gnome/shell/ui/status/keyboard.js';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import * as MessageList from 'resource:///org/gnome/shell/ui/messageList.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {ControlsState} from 'resource:///org/gnome/shell/ui/overviewControls.js';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {CallPause, appCalls, ringingCalls} from './callpause.js';
import {CellBroadcast, feedbackdRinger, wakeForWarning} from './cellbroadcast.js';
import {ChargingSounds} from './chargesound.js';
import {ComponentSync} from './componentsync.js';
import {DefaultNames, shellIcons} from './defaultnames.js';
import {FirstPin} from './firstpin.js';
import {Flashlight} from './flashlight.js';
import {FlashlightToggle} from './flashlighttoggle.js';
import {ShadeCollapse} from './shadecollapse.js';
import {ShadeTiles} from './shadetiles.js';
import {FrameLog} from './framelog.js';
import {Hotspot} from './hotspot.js';
import {HotspotToggle, NetworkManagerHotspots, openSettingsPage} from './hotspottoggle.js';
import {isHandset} from './chassis.js';
import {CollectWhenStill} from './gc.js';
import {KeyboardShell} from './keyboardshell.js';
import {KeyHaptics, tick} from './keyhaptics.js';
import {KeyPreview} from './keypreview.js';
import {LocationTile} from './locationtile.js';
import {TouchFocusKeyboard} from './oskfocus.js';
import {NoWindowMipmaps} from './mipmaps.js';
import {soundRuns, withMixer} from './mixer.js';
import {AccountRecheck} from './onlineaccounts.js';
import {OutputPlace, Outputs} from './outputs.js';
import {RingScreen, incomingCalls} from './ringscreen.js';
import {RoleVolumes} from './rolevolumes.js';
import {RotationButton} from './rotationbutton.js';
import {RotationSuggestion} from './rotationsuggestion.js';
import {ReminderFeedback, triggerFeedback} from './reminderfeedback.js';
import {RestartToAndroid} from './android.js';
import {RestartToBootloader} from './bootloader.js';
import {ScreenshotChordKeys} from './screenshotchordkeys.js';
import {SessionSwitch} from './sessionswitch.js';
import {Charger, MediaPlayers, StayAwake, pluggedSettings} from './stayawake.js';
import {StayAwakeToggle, blankPanel, hookPowerKey, isLocked, lock} from './stayawaketoggle.js';
import {MissedLight, feedbackdLight} from './missedlight.js';
import {DisplayPanel, PowerKeyWake} from './powerkey.js';
import {PrivacySwitches} from './privacy.js';
import {PrivacyIndicator} from './privacyindicator.js';
import {ModemCalls, Panel, ProximitySensor, Proximity, Speaker} from './proximity.js';
import * as Turns from './turns.js';
import {LockSounds, feedbackdSettings, shellPlayer} from './locksound.js';
import {OskKeys} from './oskkeys.js';
import {VolumeKeys} from './volumekeys.js';
import {WakeScreen, wakeForUser, wakeLocked} from './wakescreen.js';
import {WordSuggestions} from './wordsuggestions.js';
import {resetStackLeftovers} from './workspaces.js';

// @callback at the next touch or key; returns what cancels it
function onceUsed(callback) {
    const monitor = global.backend.get_core_idle_monitor();
    const id = monitor.add_user_active_watch(callback);
    return () => monitor.remove_watch(id);
}

// The parts, in the order they start: [name, make]. make(extension) returns the running part (anything with destroy()).
// A part that does not start is logged and left out; the others run.
//
// A part may carry {phoneOnly: true}: it needs a phone, and is left out on a computer (chassis.js says what a handset
// is). The parts that carry it are the ones whose purpose is a phone's: the keyboard's overlap (keyboardshell), the
// keyboard's words (wordsuggestions) and its letters above the finger (keypreview), the restarts to
// Android and to the bootloader, the session switch,
// the first PIN, the torch, the screen at the ear (proximity), the screenshot chord, the volume keys for
// an app (volumekeys), the notification light (missedlight) and the screen while it rings (ringscreen). The other parts (the on-screen keyboard's focus, the keys' haptics) keep running everywhere: their purpose is a phone's, but what they do without one is not known here.
//
// Left out of VibeOS's, and why:
// - VibeOS's look, which GNOME Mobile's own UI replaces: home, service (vibeos.Shell takes Home), statusbar, shade,
//   headsup, taskbar, keyguard, secret, authprompt, startcover, endmark, theme, contrast, gtkcss, keyboard/keyboard;
// - built on that look: power, powermenu, chord (its screenshot is Atoll's own, screenshotchord.js), keylaunch, keys
//   (Power and KeyLaunch take Keyguard, PowerMenu and the Shade), whenlocked, micprompt, pairdialog, bluetooth (their dialogs and the pairing agent take Keyguard),
//   locksound (Atoll's own follows it, locksound.js here), volume, notifysound (GNOME's own banner plays the sound), modalwatch;
// - GNOME Mobile does it itself and two would fight: rotation (a VibeOS policy of its own over mutter's; only its
//   suggestion button is Atoll's own, rotationsuggestion.js, in GNOME's look), closebutton (the title bars' ×);
// - not on an Atoll phone yet: osk (Waydroid's keyboard), dock, tvhold, tvhome (a display plugged in);
// - nothing of Atoll's asks for it: cutout (the camera hole's place, which only VibeOS's look reads), displaychange
//   (GNOME's "Keep these display settings?" moved to the built-in panel: a phone has no other, and on a computer GNOME's
//   own place, the pointer's monitor, is the right one), sounds (a key click that never sounded here: it waits for a
//   mixer only VibeOS's volume panel hands it, and vibeos.Shell's keys, which no page of Atoll's sets), language (the
//   shell in a new language at once: only VibeOS's Settings says so on the bus, GNOME's asks for a new login);
// - helpers the parts import themselves: units, l10n, haptics, chargepower, state, scanout.
// Each coupled one comes in once it takes an interface instead of VibeOS's look (roadmap 1.4).
const PARTS = [
    // The shell's components kept to the session mode: GNOME Shell's ComponentManager left the keyring's prompter on
    // under the lock screen, and a session that starts locked had GNOME's standalone gcr-prompter ask for the
    // keyring's password in a window of its own, over the apps, with no keyboard (measured on the 6T, 2026-12-05: two
    // prompts after the automatic login). componentsync.js turns the components the mode does not list off, has the
    // shell's prompter (off: every prompt cancelled) own the name, and ends a standalone prompter.
    ['componentsync', () => new ComponentSync(Main.componentManager, Main.sessionMode)],
    // Atoll's own: the app chosen for texts is "Messenger" in the shell, the one for music "Music" (defaultnames.js)
    ['defaultnames', extension => new DefaultNames({
        App: Shell.App,
        AppSystem: Shell.AppSystem,
        icons: () => shellIcons({
            stage: global.stage,
            appDisplay: Main.overview._overview?.controls?.appDisplay,
            AppIcon: AppDisplay.AppIcon,
        }),
        gettext: s => extension.gettext(s),
    })],
    // vibeos.Shell's keyboard members, for apps that make room for the keys themselves (atoll-os/atoll#1)
    ['keyboardshell', () => new KeyboardShell(), {phoneOnly: true}],
    // GJS's collection of the whole heap moved to a moment the screen is still, out of the next gesture's animation
    ['gc', () => new CollectWhenStill()],
    // windows drawn small (an app growing out of its icon, the overview's cards) with no mipmaps rebuilt at each frame
    ['mipmaps', () => new NoWindowMipmaps()],
    // frame times in the journal while $XDG_RUNTIME_DIR/vibeos-frame-log exists, to measure the session's animations
    ['framelog', () => new FrameLog()],
    // a tapped text field opens GNOME's on-screen keyboard also where the app never asks for it (a web page's fields,
    // a browser's address bar), and a button tapped while it is up is not moved away from under the finger
    ['oskfocus', () => new TouchFocusKeyboard()],
    // the charger's plug and unplug sounds, which gsd-power plays, off with Settings' Charging Sounds (chargesound.js)
    ['chargesound', extension => new ChargingSounds({
        settings: extension.getSettings(),
        sound: new Gio.Settings({schema_id: 'org.gnome.desktop.sound'}),
    })],
    // Atoll's own: a sound as the screen locks and unlocks, on with Settings' Lock Sounds (locksound.js)
    ['locksound', extension => new LockSounds({
        shield: Main.screenShield,
        settings: extension.getSettings(),
        notifications: new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}),
        feedbackd: feedbackdSettings(),
        calls: new ModemCalls(),
        play: shellPlayer(extension.gettext('Lock sound')),
    })],
    // Atoll's own: the mobile network's warnings on the lock screen, loud and until they are read (cellbroadcast.js)
    ['cellbroadcast', extension => new CellBroadcast({
        tray: Main.messageTray,
        critical: MessageTray.Urgency.CRITICAL,
        gettext: s => extension.gettext(s),
        feedback: feedbackdRinger(Gio.DBus.session, GLib),
        wake: () => wakeForWarning(Main.screenShield),
        notifications: new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}),
        Message: MessageList.Message,
        screen: () => {
            const {height} = Main.layoutManager.primaryMonitor ?? {height: 0};
            return {height, low: height < 480 * St.ThemeContext.get_for_stage(global.stage).scale_factor};
        },
        lockClock: () => Main.screenShield?._dialog?._clock,
        layout: Main.layoutManager,
        openList: () => {
            if (Main.sessionMode.isLocked)
                return;
            // on a phone the notifications are in the shade
            const {dateMenu, quickSettings} = Main.panel.statusArea;
            const {menu} = quickSettings.menu._messageList?.visible ? quickSettings : dateMenu;
            if (!menu.isOpen)
                menu.open();
        },
    })],
    // Atoll's own: a calendar event's reminder is heard and felt, not only shown (reminderfeedback.js)
    ['reminderfeedback', () => new ReminderFeedback({
        tray: Main.messageTray,
        notifications: new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}),
        trigger: () => triggerFeedback(Gio.DBus.session, GLib.Variant),
    })],
    // Atoll's own: the letter pressed on GNOME's on-screen keyboard, on a card above the finger (keypreview.js); before
    // keyhaptics, which lays over the same function and is taken away first
    ['keypreview', () => new KeyPreview(), {phoneOnly: true}],
    // GNOME's on-screen keyboard's keys tick under the finger, through feedbackd (keyhaptics.js)
    ['keyhaptics', () => new KeyHaptics()],
    // words in GNOME's keyboard strip, auto-correction and the full stop for two spaces (wordsuggestions.js, and
    // oskkeys.js, which tells it the keys)
    ['wordsuggestions', extension => new WordSuggestions({
        wordsDir: extension.dir.get_child('words').get_path(),
        learntDir: GLib.build_filenamev([GLib.get_user_data_dir(), 'atoll', 'keyboard']),
        inputMethod: Main.inputMethod,
        keyboard: Main.keyboard,
        inputSources: InputSources.getInputSourceManager(),
        purposes: Clutter.InputContentPurpose,
        hints: Clutter.InputContentHintFlags,
        settings: extension.getSettings(),
        keys: words => new OskKeys(words),
    }), {phoneOnly: true}],
    // Android's rotation suggestion with auto-rotate off, in GNOME's look (rotationsuggestion.js)
    ['rotationsuggestion', extension => new RotationSuggestion({
        turns: Turns,
        settings: extension.getSettings(),
        touchscreen: new Gio.Settings({schema_id: 'org.gnome.settings-daemon.peripherals.touchscreen'}),
        conditions: rotationConditions(),
        makeButton: onTap => new RotationButton(onTap, s => extension.gettext(s)),
    })],
    // Atoll's own: "Restart to Android…" in the power menu where the device package names an Android beside Atoll
    ['android', extension => new RestartToAndroid({gettext: s => extension.gettext(s)}), {phoneOnly: true}],
    // Atoll's own: "Restart to Bootloader…" in the power menu where the device tree has the mode
    ['bootloader', extension => new RestartToBootloader({gettext: s => extension.gettext(s)}), {phoneOnly: true}],
    // Atoll's own: "Switch Session…" in the power menu, between the sessions the phone has (atoll-try-session, by pkexec)
    ['sessionswitch', extension => new SessionSwitch({gettext: s => extension.gettext(s)}), {phoneOnly: true}],
    // Atoll's own: a freshly installed phone asks for a PIN of its own before its lock screen takes the password the
    // image carries (firstpin.js; nothing of it runs on a phone that was upgraded)
    ['firstpin', extension => new FirstPin({gettext: s => extension.gettext(s)}), {phoneOnly: true}],
    // Atoll's own: the quick settings' tiles by id, in the order and with the hiding two keys say (shadetiles.js, #115); before
    // the parts that add tiles, so they are in the order from the first
    ['shadetiles', extension => new ShadeTiles({
        menu: Main.panel.statusArea.quickSettings?.menu,
        settings: extension.getSettings(),
    })],
    // Atoll's own: the shade in two stages on the phone, collapsed (a row of icon buttons over the notifications) and
    // expanded, with the gestures between them (shadecollapse.js, #115). Only in GNOME Shell Mobile's XSMALL size class,
    // and only where the menu's private fields are as it expects; else the shade stays the shell's. After shadetiles,
    // so it is undone before the tiles' order is
    ['shadecollapse', extension => new ShadeCollapse({
        menu: Main.panel.statusArea.quickSettings?.menu,
        settings: extension.getSettings(),
        gettext: s => extension.gettext(s),
        // what the system hides: the shadetiles part knows (without it, what does not show)
        systemShows: tile => extension._parts[extension._running.indexOf('shadetiles')]?.wants(tile) ?? tile.visible,
        tick,
    })],
    // Atoll's own: a "Flashlight" tile in GNOME's quick settings where the phone has a torch LED (flashlight.js; VibeOS's
    // tile and state.js findTorch are tied to its look and its State, so the logic is rewritten lean)
    ['flashlight', extension => new Flashlight({
        makeToggle: onTap => new FlashlightToggle(onTap, s => extension.gettext(s)),
        onOpen: callback => {
            const menu = Main.panel.statusArea.quickSettings.menu;
            const id = menu.connect('open-state-changed', (_menu, open) => open && callback());
            return () => menu.disconnect(id);
        },
    }), {phoneOnly: true}],
    // Atoll's own: a "Hotspot" tile in GNOME's quick settings, as Android has one (hotspot.js, #146): it turns the
    // hotspot made in Settings up and down through NetworkManager, and opens Settings where there is none yet
    ['hotspot', extension => {
        const nm = new NetworkManagerHotspots();
        const part = new Hotspot({
            nm,
            makeToggle: (onTap, menu) => new HotspotToggle(onTap, s => extension.gettext(s), menu),
            openSettings: () => openSettingsPage('wifi'),
        });
        return {
            nm,                         // stayawake asks it whether the hotspot is on
            destroy() {
                part.destroy();
                nm.destroy();
            },
        };
    }, {phoneOnly: true}],
    // Atoll's own: a "Location" tile in GNOME's quick settings, Settings' Location Services switch (locationtile.js), where
    // the machine has GeoClue: phones and computers
    ['location', extension => new LocationTile(s => extension.gettext(s))],
    // Atoll's own: Settings' Microphone and Camera switches (Security and privacy) for every app, mirrored into the
    // permission store, which vibeos-sandbox's WirePlumber script watches: while one is blocked, no app gets the
    // microphone (or the camera), and the links one had are taken away (privacy.js). The icon in the top bar while one
    // is blocked (privacyindicator.js): GNOME has one for a camera in use, but none for a blocked microphone
    ['privacy', () => {
        const indicator = new PrivacyIndicator();
        const switches = new PrivacySwitches(() => {
            indicator.setState({micOff: switches.micOff, cameraOff: switches.cameraOff});
        });
        indicator.setState({micOff: switches.micOff, cameraOff: switches.cameraOff});
        return {
            destroy() {
                switches.destroy();
                indicator.destroy();
            },
        };
    }],
    // GNOME Online Accounts' own notification says when an account needs attention; its check at a locked start finds the
    // keyring closed, so the flagged accounts are checked again after the first unlock (onlineaccounts.js, #108)
    ['onlineaccounts', () => new AccountRecheck({shield: Main.screenShield})],
    // Atoll's own: the power key on a dark screen only wakes the phone (powerkey.js); before stayawake, which has the
    // key only while the panel is on
    ['powerkey', () => new PowerKeyWake({
        hookPowerKey,
        panel: new DisplayPanel(),
        fading: () => !!Main.screenShield?._longLightbox?.visible,
        wake: () => Main.screenShield && wakeForUser(Main.screenShield),
    })],
    // Atoll's own: what keeps the phone awake (stayawake.js): the "Stay Awake" tile in GNOME's quick settings, media
    // that plays, a hotspot that is on, whose guests would lose the network, and on a phone the charger, where GNOME's
    // Automatic Suspend is off for it (a computer's power key stays as it is). The tile's subtitle and a top bar icon
    // say when an app or a service holds it too. After powerkey, which wants the key first, and after hotspot
    ['stayawake', extension => {
        const plugged = extension._handset ? pluggedSettings() : null;
        const part = new StayAwake({
            makeToggle: onTap => new StayAwakeToggle(onTap, s => extension.gettext(s), extension.dir,
                plugged && {plugged, openSettings: () => openSettingsPage('power')}),
            hookPowerKey,
            isLocked,
            lock,
            blank: blankPanel,
            appName: id => Shell.AppSystem.get_default().lookup_app(`${id}.desktop`)?.get_name() ?? id,
        });
        const charger = plugged && new Charger(on => part.want('charger', on), plugged);
        let mixer = null;
        const noMixer = withMixer(m => (mixer = m));
        const media = new MediaPlayers((on, lingerMs) => part.want('media', on, lingerMs),
            {sounding: () => soundRuns(mixer)});
        const nm = extension._parts[extension._running.indexOf('hotspot')]?.nm;
        const hotspot = () => part.want('hotspot', !!nm.active());
        const unwatch = nm?.onChanged(hotspot);
        if (nm)
            hotspot();
        return {
            part,
            charger,
            media,                      // callpause pauses them
            destroy() {
                unwatch?.();
                noMixer();
                charger?.destroy();
                media.destroy();
                part.destroy();
            },
        };
    }],
    // Atoll's own: what plays is paused for a phone call and plays on after it (callpause.js); after stayawake, whose
    // media players it uses, and which keeps the phone awake until they play on
    ['callpause', extension => {
        const {part: awake, media} = extension._parts[extension._running.indexOf('stayawake')];
        const calls = [ringingCalls(), appCalls()];
        const output = new OutputPlace();
        const noMixer = withMixer(mixer => output.watch(mixer));
        const part = new CallPause({calls, players: media, output, hold: on => awake.want('call', on)});
        return {
            part,
            output,
            destroy() {
                part.destroy();
                noMixer();
                output.destroy();
                calls.forEach(c => c.destroy());
            },
        };
    }],
    // Atoll's own: the screen dark and deaf at the ear during a call, and in a pocket while it rings (ringscreen hands
    // in what rings), on again away from it or on the power key (proximity.js). The call
    // is ModemManager's, the sensor iio-sensor-proxy's; it works for every app that calls, as GNOME Calls does not
    // look at the sensor itself. Inert where the phone has no usable sensor
    ['proximity', () => {
        const calls = new ModemCalls();
        const sensor = new ProximitySensor();
        const speaker = new Speaker();
        const noMixer = withMixer(mixer => speaker.watch(mixer));
        const panel = new Panel();
        const display = new DisplayPanel();
        const deaf = deafTouch();
        const shield = Main.screenShield;
        const part = new Proximity({
            calls,
            sensor,
            speaker,
            lock: shield && {
                get active() {
                    return shield.active;
                },
                onChanged(callback) {
                    const id = shield.connect('active-changed', callback);
                    return () => shield.disconnect(id);
                },
            },
            isOff: () => display.isOff(),
            screen: {
                blank() {
                    deaf.on();
                    panel.blank();
                },
                restore() {
                    const lit = panel.ours;
                    deaf.off();
                    panel.restore();
                    // gsd-power may count the panel as off, and would then leave it on for good. Not while the screen
                    // is off and not locked yet: that would lift the shield, or lock out the user who takes the phone
                    // from the ear
                    if (lit && shield?.locked)
                        shield._wakeUpScreen();
                },
                leave() {
                    deaf.off();
                    if (shield?.active)
                        panel.leave();
                    else
                        panel.restore();
                },
                onLit: callback => display.onChanged(() => {
                    if (!display.isOff())
                        callback();
                }),
                wake() {
                    deaf.off();
                    panel.turnOn();
                },
            },
        });
        // first: the power key part would otherwise take the press on the dark panel and ask gsd-power instead
        const unhook = hookPowerKey(() => part.wake(), {first: true});
        return {
            get dark() {                // for wakescreen and ringscreen
                return part.dark;
            },
            // for ringscreen
            watchRinging: sources => part.watchRinging(sources),
            onAway: callback => part.onAway(callback),
            destroy() {
                unhook?.();
                part.destroy();
                display.destroy();
                deaf.off();
                sensor.destroy();
                calls.destroy();
                noMixer();
                speaker.destroy();
            },
        };
    }, {phoneOnly: true}],
    // Atoll's own: a notification, a call or an alarm lights the lock screen also when the shell turned the panel off
    // itself, which gsd-power does not know of, and not at the ear (wakescreen.js)
    ['wakescreen', extension => {
        if (!Main.screenShield)
            return {destroy() {}};
        const part = name => extension._parts[extension._running.indexOf(name)];
        return new WakeScreen({
            shield: Main.screenShield,
            panel: new DisplayPanel(),
            blank: blankPanel,
            atEar: () => !!part('proximity')?.dark,
            byKey: () => !!part('powerkey')?.asking,
            onceUsed,
        });
    }],
    // Atoll's own: the notification light while the screen is off and a notification waits, where the phone's package has
    // the key on (missedlight.js)
    ['missedlight', extension => {
        if (!Main.screenShield)
            return {destroy() {}};
        return new MissedLight({
            shield: Main.screenShield,
            tray: Main.messageTray,
            low: MessageTray.Urgency.LOW,
            panel: new DisplayPanel(),
            settings: extension.getSettings(),
            notifications: new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}),
            atEar: () => !!extension._parts[extension._running.indexOf('proximity')]?.dark,
            onceUsed,
            blink: feedbackdLight(Gio.DBus.session, GLib),
        });
    }, {phoneOnly: true}],
    // Atoll's own: Android's screenshot chord, volume down and power within 150 ms, one screenshot as GNOME's Print key
    // takes it (screenshotchord.js; VibeOS's chord.js is tied to its flash and keys.js). Its filter goes before the
    // power key's handlers, so a chord's power press reaches none of them
    ['screenshotchord', () => new ScreenshotChordKeys(), {phoneOnly: true}],
    // The volume keys for the app in front that asks for them, a camera's shutter (volumekeys.js): vibeos.Shell's
    // TakeVolumeKeys, which keyboardshell has on the bus. Between the chord, which has volume down first, and rolevolumes
    ['volumekeys', extension => {
        const calls = [ringingCalls(), appCalls()];
        const panel = new DisplayPanel();
        const part = new VolumeKeys({
            shell: extension._parts[extension._running.indexOf('keyboardshell')],
            calls,
            panel,
            ringing: () => !!extension._parts[extension._running.indexOf('rolevolumes')]?.ringing,
        });
        return {
            destroy() {
                part.destroy();
                panel.destroy();
                calls.forEach(c => c.destroy());
            },
        };
    }, {phoneOnly: true}],
    // Atoll's own: the volume slider and keys on media's, the ringtone's or the alarm's volume, where the sound policy has
    // them apart (rolevolumes.js); nothing where it has not. After screenshotchord, whose chord has volume down first
    ['rolevolumes', extension => {
        let part = null;
        const handlers = new Set();
        const noMixer = withMixer(mixer => {
            part = new RoleVolumes({
                mixer,
                indicator: () => Main.panel.statusArea.quickSettings?._volumeOutput,
                service: Main.shellDBusService,
                configDir: extension.path,
            });
            part.onChanged(() => handlers.forEach(h => h()));
        });
        return {
            get ringing() {             // for volumekeys and ringscreen
                return part?.ringing ?? false;
            },
            onChanged(callback) {
                handlers.add(callback);
                return () => handlers.delete(callback);
            },
            destroy() {
                noMixer();
                part?.destroy();
            },
        };
    }],
    // Atoll's own: the screen stays on while a call rings in or an alarm sounds (ringscreen.js); after rolevolumes, which
    // knows the sound, and wakescreen
    ['ringscreen', extension => {
        if (!Main.screenShield)
            return {destroy() {}};
        const part = name => extension._parts[extension._running.indexOf(name)];
        const calls = incomingCalls();
        const roles = part('rolevolumes');
        const sound = {
            get active() {
                return !!roles?.ringing;
            },
            onChanged: callback => roles?.onChanged(callback) ?? (() => {}),
        };
        const near = part('proximity');
        const notNear = near?.watchRinging([...calls, sound]);
        const ring = new RingScreen({
            calls,
            sound,
            panel: new DisplayPanel(),
            wake: () => (part('cellbroadcast')?.loud ? wakeForWarning : wakeLocked)(Main.screenShield),
            atEar: () => !!near?.dark,
            onAway: callback => near?.onAway(callback) ?? (() => {}),
            idleMs: () => global.backend.get_core_idle_monitor().get_idletime(),
        });
        return {
            destroy() {
                ring.destroy();
                notNear?.();
                calls.forEach(c => c.destroy());
            },
        };
    }, {phoneOnly: true}],
    // Atoll's own: where sound plays, GNOME's list behind the volume slider's arrow, for a phone (outputs.js, #55). A
    // computer keeps the list as it is
    ['outputs', extension => {
        const calls = new ModemCalls();
        let part = null;
        const noMixer = withMixer(mixer => {
            part = new Outputs({
                mixer,
                quickSettings: Main.panel.statusArea.quickSettings,
                calls,
                gettext: s => extension.gettext(s),
            });
        });
        return {
            get part() {
                return part;
            },
            destroy() {
                noMixer();
                part?.destroy();
                calls.destroy();
            },
        };
    }, {phoneOnly: true}],
];

// The touch screen made deaf while the phone is near something: the stage swallows touch and pointer events before any
// actor sees them (a grab, such as the lock screen's, does not matter: the stage sees the event first). An app's window
// gets its touch from mutter before the stage does, a call's window over the lock screen even while the shell has a grab
// (mutter-mobile's grab chrome). So an actor without a look lies over the whole screen, and mutter finds no window under
// a finger that comes down; what a finger has begun in a window before goes on there. Keys are not
// touched, so the power key and the volume keys work. Nothing here unlocks, shows or hides the lock screen.
function deafTouch() {
    const T = Clutter.EventType;
    const swallowed = new Set([T.BUTTON_PRESS, T.BUTTON_RELEASE, T.MOTION, T.SCROLL, T.TOUCH_BEGIN, T.TOUCH_UPDATE,
        T.TOUCH_END, T.TOUCH_CANCEL, T.TOUCHPAD_SWIPE, T.TOUCHPAD_PINCH, T.TOUCHPAD_HOLD, T.ENTER, T.LEAVE]);
    let id = 0, actor = null;
    return {
        on() {
            if (id)
                return;
            actor = new Clutter.Actor({name: 'atollDeafTouch', reactive: true});
            actor.add_constraint(new Clutter.BindConstraint({source: global.stage, coordinate: Clutter.BindCoordinate.SIZE}));
            global.stage.add_child(actor);
            id = global.stage.connect('captured-event', (_stage, event) =>
                swallowed.has(event.type()) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE);
        },
        off() {
            if (!id)
                return;
            global.stage.disconnect(id);
            id = 0;
            actor.destroy();
            actor = null;
        },
    };
}

// What the rotation suggestion needs of the shell (RotationSuggestion's `conditions`): the screen on and unlocked, touch
// mode, the phone's own panel alone, an app in front. connect(callback) says when any of it may have changed.
function rotationConditions() {
    const monitors = global.backend.get_monitor_manager();
    let panel = null;
    const seat = global.stage.context.get_backend().get_default_seat();
    return {
        ok() {
            const front = global.display.focus_window;
            return !Main.screenShield?.locked && !Main.sessionMode.isLocked &&
                !panel?.isOff() &&
                seat.touch_mode && Main.layoutManager.monitors.length === 1 &&
                monitors.get_monitors().some(m => m.is_builtin()) &&
                !!front && !front.minimized && front.get_window_type() === Meta.WindowType.NORMAL;
        },
        connect(callback) {
            panel = new DisplayPanel();
            const unwatchPanel = panel.onChanged(callback);
            const watch = [
                [global.display, 'notify::focus-window'], [Main.layoutManager, 'monitors-changed'],
                [seat, 'notify::touch-mode'], [Main.screenShield, 'locked-changed'],
            ].filter(([object]) => object).map(([object, signal]) => [object, object.connect(signal, callback)]);
            return () => {
                watch.forEach(([object, id]) => object.disconnect(id));
                unwatchPanel();
                panel.destroy();
                panel = null;
            };
        },
    };
}

// The session starts on GNOME's lock screen: GDM logs the owner in automatically, and without this the phone came up
// unlocked (measured on the 6T, 2026-12-05). The stage stays hidden (holdStartup(), patches/gnome-shell/0004) until the
// lock screen is up; the atoll mode's lockedStartup (0006) never shows it otherwise, and ends the session when the
// lock screen did not come up within 120 s. Only at startup: the extension stays enabled on the lock screen
// (session-modes), so it is not enabled again by an unlock. holdStartup() returns the release; lockAtStartup(release)
// locks and releases the hold once the lock screen is shown.
function holdAtStartup() {
    if (!Main.layoutManager._startingUp)
        return null;
    return Main.layoutManager.holdStartup?.() ?? (() => {});
}

function lockAtStartup(release) {
    // GNOME Shell has a lock screen only with GDM and systemd (LoginManager.canLock()): without one the hold stays
    if (!Main.screenShield) {
        console.error('Atoll: no lock screen to start on (no GDM?): the stage stays hidden');
        return;
    }
    if (Main.screenShield.locked) {
        release();
        return;
    }
    // A shell without holdStartup() (no VibeOS patch 0004: Fedora's GNOME Mobile, Debian's own) loads extensions while
    // its startup animation may already run, and a lock in the middle of it hid the overview whose first allocation the
    // animation awaits: the startup never completed (atoll/sim on Fedora, 2026-12-10, not on every start). There is no
    // hidden stage to keep on such a shell anyway, so it locks once the startup is complete
    if (!Main.layoutManager.holdStartup && Main.layoutManager._startingUp) {
        const id = Main.layoutManager.connect('startup-complete', () => {
            Main.layoutManager.disconnect(id);
            lockAtStartup(release);
        });
        return;
    }
    let id = Main.screenShield.connect('lock-screen-shown', () => {
        Main.screenShield.disconnect(id);
        id = 0;
        release();
    });
    Main.screenShield.lock(false);
    // The shell shows the lock screen without locking when the phone goes to sleep, or idle, before this: then lock() only
    // locks, and there is no lock-screen-shown to come
    if (id && Main.screenShield.locked && Main.screenShield.lockScreenShown) {
        Main.screenShield.disconnect(id);
        release();
    }
    console.log(`Atoll: locked at startup: ${Main.screenShield.locked}`);
}

// A held startup has no startup animation, so the overview's controls are first allocated when a gesture first shows
// the overview, and that gesture found none of the boxes it takes its distance from: from then on every swipe from the
// bottom edge logged "Invalid position" and a swipe up and back down left the overview over the app (the 6T's first
// Atoll session, 2026-12-05; atoll/tests/gestures.sh). The controls are laid out before the gesture reads them.
// fixed upstream in VibeOS: patches/gnome-shell/0010 (pulpoff/vibeos#56); remove once /opt/gnome-mobile carries it
function layOutBeforeOverviewGesture() {
    const controls = Main.overview._overview?.controls;
    if (!controls?.overviewGestureBegin || !controls.layoutManager?.getWorkspacesBoxForState)
        return null;
    const begin = controls.overviewGestureBegin;
    controls.overviewGestureBegin = function (...args) {
        if (!this.layoutManager.getWorkspacesBoxForState(ControlsState.HIDDEN))
            this.get_allocation_box();
        return begin.apply(this, args);
    };
    return () => delete controls.overviewGestureBegin;
}

// The phone's app grid has no dash, so GNOME Shell Mobile keeps no favourites there (AppFavorites.reload() returns early
// in the XSMALL size class), and the grid leaves out every favourite, for the dash shows them. But reload() returns
// without forgetting the favourites it loaded before the size class became XSMALL, and those apps were in neither:
// Epiphany, Nautilus, Software and Calculator, the apps Atoll switches to, were missing from the grid (VibeOS's
// gnome-shell 51.1.mobile.22 in atoll/sim, 2026-12-10; Fedora's 51.2.mobile.8 came up XSMALL and had none).
// Upstream report: atoll-os/linux-fajita#18, to file by hand with gnome-shell-mobile; remove once it is fixed there
function forgetFavoritesOnPhone() {
    const favorites = AppFavorites.getAppFavorites();
    if (typeof favorites.reload !== 'function' || Layout.SizeClass?.XSMALL === undefined)
        return null;
    favorites.reload = function () {
        if (Main.layoutManager.size_class === Layout.SizeClass.XSMALL)
            this._favorites = {};
        return Object.getPrototypeOf(this).reload.call(this);
    };
    const update = () => {
        favorites.reload();
        favorites.emit('changed');
    };
    update();
    return () => {
        delete favorites.reload;
        update();
    };
}

export default class AtollExtension extends Extension {
    async enable() {
        const run = this._run = {};
        this._parts = [];
        this._running = [];
        this._skipped = [];
        this._started = false;
        // what this machine is: a handset (the 6T) or a computer. The phone's parts are left out on a computer, and so
        // is the locked startup: a desktop's user logs in themselves and does not come to a lock screen (chassis.js)
        const handset = isHandset(this.getSettings());
        this._handset = handset;
        try {
            // after mutter's prefs have the reset: the tracker lays out again and gives each window its workspace
            resetStackLeftovers(undefined, () => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                Main.wm.workspaceTracker?._redoLayout?.();
                return GLib.SOURCE_REMOVE;
            }));
        } catch (e) {
            console.error(`Atoll: workspace settings not reset: ${e}`);
        }
        this._restoreOverviewGesture = layOutBeforeOverviewGesture();
        this._restoreFavorites = forgetFavoritesOnPhone();
        // locked first, before any part starts: a lock that came while the startup animation ran left that animation
        // unfinished, and the startup never completed (Debian's gnome-shell 51 in CI, 2026-12-06); a shell without
        // holdStartup() locks once its startup is complete (lockAtStartup). Fails closed: locked even when no
        // part starts. Only on a phone: a computer's session starts unlocked, the way its user left it
        if (handset) {
            const release = holdAtStartup();
            if (release)
                lockAtStartup(release);
        }
        // At the session's start the shell enables its extensions before it makes the service gsd-media-keys' grabs go
        // through (main.js: start()), and the parts that take the power key need it. It is there a moment later
        while (!Main.shellDBusService) {
            await new Promise(resolve => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                resolve();
                return GLib.SOURCE_REMOVE;
            }));
            // disable() may have run meanwhile, and enable() again after it
            if (this._run !== run)
                return;
        }
        for (const [name, make, {phoneOnly} = {}] of PARTS) {
            if (phoneOnly && !handset) {
                this._skipped.push(name);
                continue;
            }
            try {
                this._parts.push(make(this));
                this._running.push(name);
            } catch (e) {
                console.error(`Atoll: ${name} did not start: ${e}`);
            }
        }
        this._started = true;
        console.log(`Atoll: ${this._running.length} of ${PARTS.length} parts running: ${this._running.join(' ')} ` +
            `(${GLib.get_monotonic_time()})`);
        if (this._skipped.length)
            console.log(`Atoll: ${this._skipped.length} of ${PARTS.length} parts skipped (not a handset): ` +
                `${this._skipped.join(' ')}`);
    }

    disable() {
        this._run = null;
        this._restoreOverviewGesture?.();
        this._restoreOverviewGesture = null;
        this._restoreFavorites?.();
        this._restoreFavorites = null;
        for (const part of this._parts?.reverse() ?? [])
            part.destroy();
        this._parts = [];
        this._running = [];
        this._skipped = [];
        this._started = false;
    }
}
