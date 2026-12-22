// hotspot.sh's test: shell-atoll/hotspot.js on gjs alone, with a stand-in NetworkManager.
//   A  the tile follows NetworkManager: off, on with the network's name as subtitle, unavailable without a device
//   B  a tap with a hotspot set up turns on the one used last; a tap while on turns it off
//   C  no hotspot set up: a tap opens Settings and turns nothing on
//   D  Wi-Fi off: a tap turns it on, shows on while waiting, and activates once the device is ready
//   E  Wi-Fi never ready: given up after READY_TIMEOUT_MS, the tile off again; a second tap while waiting calls it off
//   F  unavailable: a tap does nothing; a failed activation shows off; destroy() stops the wait and the watch
//   G  the menu: off, on, none set up; the devices connected (asked while the menu is open and the hotspot on, every
//      CLIENTS_POLL_MS; the row left out where unreadable); Hotspot Settings
//   H  the password: read only when "Show password" goes on, dropped when it goes off, the menu closes or the hotspot
//      goes down; an open network has none; the QR code shows with it (hotspot.sh: no password in the output)
//   K  locked: only the network's name and the number of devices; the password is not read, a shown one and the QR code
//      are dropped when the screen locks, and nothing opens Settings
//   I  wifiQrText: WPA and open networks, escaping, hexadecimal values quoted; countStations on iw's text
//   J  the QR code's pixels from GnomeQR (where its typelib is there)
import {CLIENTS_POLL_MS, Hotspot, READY_TIMEOUT_MS, countStations, wifiQrText} from '../shell-atoll/hotspot.js';
import {qrPixels} from '../shell-atoll/hotspotqr.js';

// hotspot.sh looks through everything this prints, and what the part logs, for the password
const PASSWORD = 'hunter2-s3cret';
const settle = async () => {
    for (let i = 0; i < 6; i++)
        await Promise.resolve();
};

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

function rig({device = true, enabled = true, ready = true, hotspots = [], active = null, fail = false,
    count = 2, password = PASSWORD, locked = false} = {}) {
    const t = {locked, device, enabled, isReady: ready, list: hotspots, current: active, fail, callbacks: new Set(),
        activated: [], deactivated: 0, settings: 0, enabledCalls: 0, timers: new Map(), id: 0, shown: null,
        count, password, passwordCalls: 0, clientCalls: 0, models: 0, model: null, pending: []};
    t.changed = () => [...t.callbacks].forEach(c => c());
    const nm = {
        onChanged: cb => {
            t.callbacks.add(cb);
            return () => t.callbacks.delete(cb);
        },
        hasDevice: () => t.device,
        ready: () => t.enabled && t.isReady,
        active: () => t.current,
        hotspots: () => t.list,
        wirelessEnabled: () => t.enabled,
        enableWireless: () => {
            t.enabledCalls++;
            t.enabled = true;
        },
        activate: id => {
            t.activated.push(id);
            return t.fail ? Promise.reject(new Error('refused')) : Promise.resolve();
        },
        deactivate: () => {
            t.deactivated++;
            return Promise.resolve();
        },
        // a stand-in answer waits for t.answer() where t.hold is set
        password: () => {
            t.passwordCalls++;
            return answer(t, () => {
                if (t.password instanceof Error)
                    throw t.password;
                return t.password;
            });
        },
        clients: () => {
            t.clientCalls++;
            return answer(t, () => {
                if (t.count instanceof Error)
                    throw t.count;
                return t.count;
            });
        },
    };
    t.hotspot = new Hotspot({
        nm,
        makeToggle: (onTap, menu) => {
            t.tap = onTap;
            t.menu = menu;
            return {
                get locked() {
                    return t.locked;
                },
                setState: s => (t.shown = s),
                setMenu: m => {
                    t.models++;
                    t.model = m;
                },
                destroy: () => (t.destroyed = true),
            };
        },
        openSettings: () => t.settings++,
        later: (ms, cb) => {
            const id = ++t.id;
            t.timers.set(id, [ms, cb]);
            return () => t.timers.delete(id);
        },
    });
    t.lock = locked => {
        t.locked = locked;
        t.menu.lockChanged?.();
    };
    t.fire = () => {
        const all = [...t.timers.values()];
        t.timers.clear();
        all.forEach(([, cb]) => cb());
    };
    return t;
}

function answer(t, value) {
    if (!t.hold)
        return new Promise(resolve => resolve(value()));
    return new Promise((resolve, reject) => t.pending.push(() => {
        try {
            resolve(value());
        } catch (e) {
            reject(e);
        }
    }));
}

const home = {id: 'h1', ssid: 'Phone', secured: true, timestamp: 200};
const old = {id: 'h0', ssid: 'Old', secured: true, timestamp: 100};
const open = {id: 'h2', ssid: 'Lobby', secured: false, timestamp: 300};
const live = {id: 'h1', ssid: 'Phone', secured: true};

{
    const t = rig({hotspots: [home]});
    check('A off', t.shown.state === 'off' && t.shown.ssid === null);
    t.current = {id: 'h1', ssid: 'Phone'};
    t.changed();
    check('A on, the name as subtitle', t.shown.state === 'on' && t.shown.ssid === 'Phone');
    t.device = false;
    t.changed();
    check('A no Wi-Fi device: unavailable', t.shown.state === 'unavailable');
}
{
    const t = rig({hotspots: [old, home]});
    t.tap();
    check('B a tap turns on the one used last', t.activated.join() === 'h1' && t.settings === 0);
    t.current = {id: 'h1', ssid: 'Phone'};
    t.changed();
    t.tap();
    check('B a tap while on turns it off', t.deactivated === 1 && t.activated.length === 1);
    check('B and the tile shows what NetworkManager says', t.shown.state === 'on');
}
{
    const t = rig();
    t.tap();
    check('C none set up: Settings, nothing turned on', t.settings === 1 && t.activated.length === 0);
    check('C the tile stays off', t.shown.state === 'off');
}
{
    const t = rig({enabled: false, hotspots: [home]});
    t.tap();
    check('D Wi-Fi turned on, nothing activated yet', t.enabledCalls === 1 && t.activated.length === 0);
    check('D the tile shows on while waiting', t.shown.state === 'on' && t.shown.ssid === 'Phone');
    t.isReady = false;
    t.changed();
    check('D not ready yet: still waiting', t.activated.length === 0 && t.timers.size === 1);
    t.isReady = true;
    t.changed();
    check('D ready: activated once, the timer gone', t.activated.join() === 'h1' && t.timers.size === 0);
    t.changed();
    check('D and only once', t.activated.length === 1);
}
{
    let t = rig({enabled: false, ready: false, hotspots: [home]});
    t.tap();
    t.fire();
    check('E never ready: given up, the tile off', t.activated.length === 0 && t.shown.state === 'off');
    t.isReady = true;
    t.changed();
    check('E and no late activation', t.activated.length === 0);
    t = rig({enabled: false, ready: false, hotspots: [home]});
    t.tap();
    t.tap();
    check('E a second tap calls the wait off', t.timers.size === 0 && t.shown.state === 'off');
    t.isReady = true;
    t.changed();
    check('E and nothing comes up after', t.activated.length === 0);
}
{
    let t = rig({device: false, hotspots: [home]});
    t.tap();
    check('F unavailable: a tap does nothing', t.activated.length === 0 && t.settings === 0 &&
        t.shown.state === 'unavailable');
    t = rig({hotspots: [home], fail: true});
    t.tap();
    await Promise.resolve();
    await Promise.resolve();
    check('F a refused activation: off', t.activated.length === 1 && t.shown.state === 'off');
    t = rig({enabled: false, ready: false, hotspots: [home]});
    t.tap();
    t.hotspot.destroy();
    check('F destroy: no timer, no watch, the tile gone', t.timers.size === 0 && t.callbacks.size === 0 &&
        t.destroyed === true);
}
check('READY_TIMEOUT_MS is set', READY_TIMEOUT_MS > 0);

{
    // G the menu
    let t = rig();
    check('G none set up: no name, nothing to show', t.model.ssid === null && !t.model.on && t.model.qr === null);
    t.menu.settings();
    check('G Hotspot Settings opens Settings', t.settings === 1);
    t = rig({hotspots: [old, home]});
    check('G off: the name of the one used last, no devices, no QR code',
        t.model.ssid === 'Phone' && !t.model.on && t.model.devices === null && t.model.qr === null &&
        !t.model.revealed && t.model.password === null);
    t.current = live;
    t.changed();
    check('G on, the menu closed: nothing is asked', t.model.on && t.model.devices === null && t.clientCalls === 0 &&
        t.timers.size === 0);
    const before = t.models;
    t.changed();
    check('G the same model is not pushed again', t.models === before);
    t.menu.opened(true);
    await settle();
    check('G menu opened: the devices connected', t.model.devices === 2 && t.clientCalls === 1);
    check('G and asked again every CLIENTS_POLL_MS', t.timers.size === 1 && [...t.timers.values()][0][0] === CLIENTS_POLL_MS);
    t.count = 3;
    t.fire();
    await settle();
    check('G the count follows', t.model.devices === 3 && t.clientCalls === 2 && t.timers.size === 1);
    t.count = 0;
    t.fire();
    await settle();
    check('G none connected: 0, the row stays', t.model.devices === 0);
    t.count = null;
    t.fire();
    await settle();
    check('G unreadable (null): the row is left out', t.model.devices === null);
    t.count = new Error('no iw');
    t.fire();
    await settle();
    check('G a failing read: the row left out, still asked later', t.model.devices === null && t.timers.size === 1);
    t.menu.opened(false);
    check('G menu closed: the asking stops', t.timers.size === 0 && t.model.devices === null);
    t.menu.opened(true);
    await settle();
    t.current = null;
    t.changed();
    check('G hotspot off with the menu open: the asking stops, no devices',
        t.timers.size === 0 && t.model.devices === null && !t.model.on);
    t.count = 2;
    t.current = live;
    t.changed();
    await settle();
    check('G and it asks again when the hotspot comes back', t.model.devices === 2 && t.timers.size === 1);
    t.hotspot.destroy();
    check('G destroy: the asking ends', t.timers.size === 0);

    t = rig({hotspots: [home], active: live});
    t.hold = true;
    t.menu.opened(true);
    t.menu.opened(false);
    t.pending.splice(0).forEach(f => f());
    await settle();
    check('G an answer after the menu closed is dropped', t.model.devices === null && t.timers.size === 0);
    t.hold = false;
}

{
    // H the password
    let t = rig({hotspots: [home], active: live});
    t.menu.opened(true);
    await settle();
    check('H on, the switch off: no password read, none in the model, no QR code',
        t.passwordCalls === 0 && t.model.password === null && !t.model.revealed && t.model.qr === null &&
        t.model.secured && !JSON.stringify(t.model).includes(PASSWORD));
    t.menu.reveal(true);
    await settle();
    check('H the switch on: read once, shown, and the QR code with it', t.passwordCalls === 1 &&
        t.model.revealed && t.model.password === PASSWORD && t.model.qr === `WIFI:T:WPA;S:Phone;P:${PASSWORD};;`);
    t.count = 4;
    t.fire();
    await settle();
    check('H it stays while the count refreshes', t.model.password === PASSWORD && t.model.devices === 4);
    t.menu.reveal(false);
    check('H the switch off: password and QR code gone', !t.model.revealed && t.model.password === null &&
        t.model.qr === null && !JSON.stringify(t.model).includes(PASSWORD));
    t.menu.reveal(true);
    await settle();
    t.menu.opened(false);
    check('H the menu closed: dropped', !t.model.revealed && t.model.password === null && t.model.qr === null);
    t.menu.opened(true);
    check('H and not back when it opens again', !t.model.revealed);
    t.menu.reveal(true);
    await settle();
    t.current = null;
    t.changed();
    check('H the hotspot down: dropped', !t.model.revealed && t.model.password === null && !t.model.on);
    t.current = live;
    t.changed();
    check('H and not back when it comes up again', !t.model.revealed && t.model.password === null);

    t = rig({hotspots: [home], active: live});
    t.menu.opened(true);
    t.hold = true;
    t.menu.reveal(true);
    t.menu.reveal(false);
    t.pending.splice(0).forEach(f => f());
    await settle();
    check('H an answer after the switch went off again is dropped', !t.model.revealed && t.model.password === null);
    t.menu.reveal(true);
    t.menu.opened(false);
    t.pending.splice(0).forEach(f => f());
    await settle();
    check('H an answer after the menu closed is dropped', !t.model.revealed && t.model.password === null);
    t.hold = false;

    t = rig({hotspots: [home], active: live, password: new Error('no secret agent')});
    t.menu.opened(true);
    t.menu.reveal(true);
    await settle();
    check('H no password to read: the switch is answered with off', !t.model.revealed && t.model.password === null);
    t = rig({hotspots: [home], active: live, password: ''});
    t.menu.opened(true);
    t.menu.reveal(true);
    await settle();
    check('H an empty password counts as none', !t.model.revealed && t.model.password === null);

    t = rig({hotspots: [open], active: {id: 'h2', ssid: 'Lobby', secured: false}});
    check('H open network: the QR code at once, nothing secured', t.model.qr === 'WIFI:T:nopass;S:Lobby;;' &&
        !t.model.secured);
    t.menu.reveal(true);
    await settle();
    check('H and no password to ask for', t.passwordCalls === 0 && t.model.password === null && !t.model.revealed);

    t = rig({hotspots: [home]});
    t.menu.reveal(true);
    await settle();
    check('H the hotspot off: no password read', t.passwordCalls === 0);

}

{
    // K the locked phone
    const bare = m => m.locked === true && !m.secured && !m.revealed && m.password === null && m.qr === null &&
        !JSON.stringify(m).includes(PASSWORD);
    let t = rig({hotspots: [home], active: live, locked: true});
    t.menu.opened(true);
    await settle();
    check('K locked: the name and the devices, nothing else', t.model.ssid === 'Phone' && t.model.on &&
        t.model.devices === 2 && bare(t.model), JSON.stringify(t.model));
    t.menu.reveal(true);
    await settle();
    check('K locked: the password is not even read', t.passwordCalls === 0 && bare(t.model));
    t.menu.settings();
    check('K locked: Settings is not opened', t.settings === 0);
    t.lock(false);
    check('K unlocked: the switch is back, still off', t.model.locked === false && t.model.secured && !t.model.revealed &&
        t.model.password === null);
    t.menu.reveal(true);
    await settle();
    check('K unlocked: and works', t.model.password === PASSWORD);
    t.lock(true);
    check('K the screen locks: the shown password and QR code are dropped', bare(t.model));
    t.lock(false);
    check('K and not back after the unlock', !t.model.revealed && t.model.password === null && t.model.qr === null);
    t.hold = true;
    t.menu.reveal(true);
    t.lock(true);
    t.lock(false);
    t.pending.splice(0).forEach(f => f());
    await settle();
    check('K an answer from before the lock is dropped', !t.model.revealed && t.model.password === null);
    t.hold = false;

    t = rig({hotspots: [open], active: {id: 'h2', ssid: 'Lobby', secured: false}, locked: true});
    check('K an open network: no QR code either', t.model.ssid === 'Lobby' && bare(t.model));
    t.lock(false);
    check('K and there again after the unlock', t.model.qr === 'WIFI:T:nopass;S:Lobby;;');

    t = rig({locked: true});
    t.tap();
    check('K none set up: a tap does not open Settings', t.settings === 0 && t.shown.state === 'off');
    t = rig({hotspots: [home], locked: true});
    t.tap();
    check('K a tap still turns the hotspot on', t.activated.join() === 'h1');
}

{
    // I the texts
    check('I WPA', wifiQrText({ssid: 'Phone', password: 'secret1!'}) === 'WIFI:T:WPA;S:Phone;P:secret1!;;');
    check('I open', wifiQrText({ssid: 'Lobby'}) === 'WIFI:T:nopass;S:Lobby;;');
    check('I open, null password', wifiQrText({ssid: 'Lobby', password: null}) === 'WIFI:T:nopass;S:Lobby;;');
    check('I escaped', wifiQrText({ssid: 'a;b:c,d"e\\f', password: 'p;q'}) ===
        'WIFI:T:WPA;S:a\\;b\\:c\\,d\\"e\\\\f;P:p\\;q;;');
    check('I hexadecimal only: quoted', wifiQrText({ssid: 'CAFE', password: '12345678'}) ===
        'WIFI:T:WPA;S:"CAFE";P:"12345678";;');
    check('I spaces and non-ASCII as they are', wifiQrText({ssid: 'Mein Netz ä', password: 'x y'}) ===
        'WIFI:T:WPA;S:Mein Netz ä;P:x y;;');
    const dump = 'Station aa:bb:cc:00:00:01 (on wlan0)\n\tinactive time:\t10 ms\nStation aa:bb:cc:00:00:02 (on wlan0)\n' +
        '\trx bytes:\t1\n';
    check('I two stations', countStations(dump) === 2);
    check('I none', countStations('') === 0);
    check('I only lines that start with Station', countStations('\tStation x\nrx Station y\n') === 0);
}

{
    // J the pixels
    const code = qrPixels('WIFI:T:WPA;S:Phone;P:secret1!;;');
    if (!code) {
        console.log('TEST SKIP J no GnomeQR typelib here');
    } else {
        const data = code.bytes.toArray();
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) {
            if (data[i] < 128)
                dark++;
        }
        check('J a square of RGBA pixels at least 200 wide', code.size >= 200 && data.length === code.size * code.size * 4,
            `(${code.size})`);
        check('J dark and light pixels', dark > 0 && dark < code.size * code.size);
        const other = qrPixels('WIFI:T:nopass;S:Lobby;;');
        const same = other.size === code.size && other.bytes.toArray().every((b, i) => b === data[i]);
        check('J another text, another code', !same);
    }
}

if (failures) {
    console.log(`${failures} FAILED`);
    imports.system.exit(1);
}
console.log('all passed');
