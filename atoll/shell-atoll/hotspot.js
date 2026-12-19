// A Hotspot tile in GNOME's quick settings, as Android has one (atoll-os/atoll#146). The tile itself is
// hotspottoggle.js (GNOME's QuickToggle); this part decides what it shows and what a tap does, on NetworkManager.
//
// GNOME has no such tile: Settings → Wi-Fi → "Turn On Wi-Fi Hotspot…" makes a NetworkManager connection (mode ap,
// IPv4 shared), and the shell's Wi-Fi menu only shows that one is on. The tile turns the hotspot connection that was
// used last up and down on the phone's Wi-Fi device; it makes none. Where there is none yet, a tap opens Settings'
// Wi-Fi page, where its "Turn On Wi-Fi Hotspot…" asks for the network's name and password, instead of guessing them.
//
// With Wi-Fi off, a tap turns it on and brings the hotspot up once the device can take it (READY_TIMEOUT_MS at most).
// The 6T's chip (wcn3990) could run a client and an access point at once (iw list, 2026-12-19), but NetworkManager
// drives one interface: the Wi-Fi network the phone was on is left while the hotspot is up, and it joins it again
// after. The hotspot shares whatever the phone is online by, mobile data then.
//
// The tile shows what NetworkManager says, not what was asked for: on (its subtitle the network's name) while a hotspot
// connection is active or coming up on the device, off otherwise, unavailable without a Wi-Fi device.
//
// Not here yet (#146): its menu (connected devices, the name and password, a QR code to join, "Hotspot Settings").
import GLib from 'gi://GLib';

export const READY_TIMEOUT_MS = 10000;

export class Hotspot {
    // @nm: NetworkManager as this part needs it (hotspottoggle.js's NetworkManagerHotspots, the tests' stand-in):
    //   onChanged(callback) => disconnect   anything below changed
    //   hasDevice()                         there is a Wi-Fi device
    //   ready()                             the Wi-Fi device can take a connection (on, not unavailable)
    //   active()                            {id, ssid} of the hotspot connection active or activating on it, or null
    //   hotspots()                          [{id, ssid, timestamp}], the hotspot connections there are
    //   wirelessEnabled(), enableWireless()
    //   activate(id) => Promise, deactivate() => Promise
    // @makeToggle: (onTap) => the tile, with setState({state: 'on'|'off'|'unavailable', ssid}) and destroy()
    // @openSettings: () => Settings' Wi-Fi page
    // @later: (ms, callback) => cancel
    constructor({nm, makeToggle, openSettings, later = timeout}) {
        this._nm = nm;
        this._openSettings = openSettings;
        this._later = later;
        this._waiting = null;           // {cancel, unwatch, ssid}: Wi-Fi turned on, the hotspot comes once it is ready
        this._toggle = makeToggle(() => this._tap());
        this._unwatch = nm.onChanged(() => this._show());
        this._show();
    }

    get state() {
        if (!this._nm.hasDevice())
            return 'unavailable';
        return this._nm.active() ? 'on' : 'off';
    }

    // while Wi-Fi comes up for a tap, the tile shows on already
    _show() {
        if (this._waiting && this.state !== 'unavailable')
            this._toggle?.setState({state: 'on', ssid: this._waiting.ssid});
        else
            this._toggle?.setState({state: this.state, ssid: this._nm.active()?.ssid ?? null});
    }

    // the hotspot connection used last, or null
    _newest() {
        const all = this._nm.hotspots();
        return all.length ? all.reduce((a, b) => ((b.timestamp ?? 0) > (a.timestamp ?? 0) ? b : a)) : null;
    }

    // GNOME's toggle flips itself on a tap; it is set back to what NetworkManager says right after
    _tap() {
        this._act();
        this._show();
    }

    _act() {
        const state = this.state;
        if (state === 'unavailable')
            return;
        // a tap while Wi-Fi comes up for the last one: that is called off
        if (this._waiting) {
            this._stopWaiting();
            return;
        }
        if (state === 'on') {
            this._nm.deactivate().catch(e => console.error(`Atoll: hotspot: not turned off: ${e.message ?? e}`));
            return;
        }
        const hotspot = this._newest();
        if (!hotspot) {
            console.log('Atoll: hotspot: none set up yet; opening Settings\' Wi-Fi page');
            this._openSettings();
            return;
        }
        if (this._nm.ready()) {
            this._activate(hotspot);
            return;
        }
        if (!this._nm.wirelessEnabled())
            this._nm.enableWireless();
        this._waitThenActivate(hotspot);
    }

    _activate(hotspot) {
        console.log('Atoll: hotspot: turning it on');
        this._nm.activate(hotspot.id).catch(e => {
            console.error(`Atoll: hotspot: not turned on: ${e.message ?? e}`);
            this._show();
        });
    }

    _waitThenActivate(hotspot) {
        const unwatch = this._nm.onChanged(() => {
            if (!this._nm.ready())
                return;
            this._stopWaiting();
            this._activate(hotspot);
            this._show();
        });
        const cancel = this._later(READY_TIMEOUT_MS, () => {
            this._waiting = null;
            unwatch();
            console.error(`Atoll: hotspot: Wi-Fi was not ready after ${READY_TIMEOUT_MS} ms; not turned on`);
            this._show();
        });
        this._waiting = {cancel, unwatch, ssid: hotspot.ssid};
    }

    _stopWaiting() {
        const waiting = this._waiting;
        this._waiting = null;
        waiting?.cancel();
        waiting?.unwatch();
    }

    destroy() {
        this._stopWaiting();
        this._unwatch?.();
        this._unwatch = null;
        this._toggle?.destroy();
        this._toggle = null;
    }
}

function timeout(ms, callback) {
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        callback();
        return GLib.SOURCE_REMOVE;
    });
    return () => GLib.source_remove(id);
}
