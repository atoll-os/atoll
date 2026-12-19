// hotspot.sh's test: shell-atoll/hotspot.js on gjs alone, with a stand-in NetworkManager.
//   A  the tile follows NetworkManager: off, on with the network's name as subtitle, unavailable without a device
//   B  a tap with a hotspot set up turns on the one used last; a tap while on turns it off
//   C  no hotspot set up: a tap opens Settings and turns nothing on
//   D  Wi-Fi off: a tap turns it on, shows on while waiting, and activates once the device is ready
//   E  Wi-Fi never ready: given up after READY_TIMEOUT_MS, the tile off again; a second tap while waiting calls it off
//   F  unavailable: a tap does nothing; a failed activation shows off; destroy() stops the wait and the watch
import {Hotspot, READY_TIMEOUT_MS} from '../shell-atoll/hotspot.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

function rig({device = true, enabled = true, ready = true, hotspots = [], active = null, fail = false} = {}) {
    const t = {device, enabled, isReady: ready, list: hotspots, current: active, fail, callbacks: new Set(),
        activated: [], deactivated: 0, settings: 0, enabledCalls: 0, timers: new Map(), id: 0, shown: null};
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
    };
    t.hotspot = new Hotspot({
        nm,
        makeToggle: onTap => {
            t.tap = onTap;
            return {setState: s => (t.shown = s), destroy: () => (t.destroyed = true)};
        },
        openSettings: () => t.settings++,
        later: (ms, cb) => {
            const id = ++t.id;
            t.timers.set(id, [ms, cb]);
            return () => t.timers.delete(id);
        },
    });
    t.fire = () => {
        const all = [...t.timers.values()];
        t.timers.clear();
        all.forEach(([, cb]) => cb());
    };
    return t;
}

const home = {id: 'h1', ssid: 'Phone', timestamp: 200};
const old = {id: 'h0', ssid: 'Old', timestamp: 100};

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

if (failures) {
    console.log(`${failures} FAILED`);
    imports.system.exit(1);
}
console.log('all passed');
