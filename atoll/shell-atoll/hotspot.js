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
// Its menu (#146) tells what is up: how many devices are connected, the network's name, the password and a QR code to
// join, and "Hotspot Settings". The password is read from NetworkManager only when the "Show password" switch is turned
// on, held only while it stays on (and the menu open), and never logged; the QR code carries it, so it shows with it
// (an open network has none: its code shows at once). The count is what the nl80211 station list says (clients()),
// asked while the menu is open and the hotspot is on, every CLIENTS_POLL_MS. Where it cannot be read the row is left out.
//
// The extension runs on the lock screen too, where anyone who picks the phone up can open that menu. While locked it has
// the network's name and the number of devices only: the password is not read, one that shows is dropped when the screen
// locks, no QR code (an open network's neither), and nothing here opens Settings. The tile still turns the hotspot on
// and off, as the shell's own Wi-Fi tile does.
import GLib from 'gi://GLib';

export const READY_TIMEOUT_MS = 10000;
export const CLIENTS_POLL_MS = 5000;

// the text a camera reads to join a network, in the common WIFI: format
// (WIFI:T:WPA;S:<name>;P:<password>;;, an open network WIFI:T:nopass;S:<name>;;): \ ; , : " in a value are escaped, and
// a value of hexadecimal digits only is quoted, or the reader takes it for the bytes of a name or a key
export function wifiQrText({ssid, password = null}) {
    const value = text => {
        const escaped = text.replace(/[\\;,:"]/g, c => `\\${c}`);
        return /^[0-9a-fA-F]+$/.test(text) ? `"${escaped}"` : escaped;
    };
    return password
        ? `WIFI:T:WPA;S:${value(ssid)};P:${value(password)};;`
        : `WIFI:T:nopass;S:${value(ssid)};;`;
}

// the stations in `iw dev <interface> station dump`: one "Station <address> (on <interface>)" line each
export function countStations(text) {
    return (text.match(/^Station /gm) ?? []).length;
}

export class Hotspot {
    // @nm: NetworkManager as this part needs it (hotspottoggle.js's NetworkManagerHotspots, the tests' stand-in):
    //   onChanged(callback) => disconnect   anything below changed
    //   hasDevice()                         there is a Wi-Fi device
    //   ready()                             the Wi-Fi device can take a connection (on, not unavailable)
    //   active()                            {id, ssid, secured} of the hotspot connection active or activating on it, or null
    //   hotspots()                          [{id, ssid, secured, timestamp}], the hotspot connections there are
    //   password(id) => Promise<string>     the connection's password (rejects where there is none to read)
    //   clients() => Promise<number|null>   the devices connected to the active hotspot, null where that cannot be read
    //   wirelessEnabled(), enableWireless()
    //   activate(id) => Promise, deactivate() => Promise
    // @makeToggle: (onTap, menu) => the tile, with setState({state: 'on'|'off'|'unavailable', ssid}),
    //   setMenu(model), destroy() and locked: the phone is locked (anything but false counts as locked). menu is what
    //   its menu tells back: {opened(open), reveal(shown), settings(), lockChanged(): locked may have changed}.
    //   model: {locked, ssid: the network's name (the active one's, else the last one's; null: none set up), on,
    //     devices: number|null, secured, revealed, password: only while revealed, qr: the text of the QR code or null}
    // @openSettings: () => Settings' Wi-Fi page
    // @later: (ms, callback) => cancel
    constructor({nm, makeToggle, openSettings, later = timeout}) {
        this._nm = nm;
        this._openSettings = openSettings;
        this._later = later;
        this._waiting = null;           // {cancel, unwatch, ssid}: Wi-Fi turned on, the hotspot comes once it is ready
        this._menuOpen = false;
        this._revealed = null;          // {id, password}: the "Show password" switch is on
        this._revealToken = 0;
        this._clients = null;
        this._clientsToken = 0;
        this._polling = null;           // null, or {cancel}: the count is asked while the menu is open and the hotspot on
        this._lastMenu = null;
        this._toggle = makeToggle(() => this._tap(), {
            opened: open => this._menuOpened(open),
            reveal: shown => this._reveal(shown),
            settings: () => this._settings(),
            lockChanged: () => this._lockChanged(),
        });
        this._unwatch = nm.onChanged(() => this._show());
        this._show();
    }

    get _locked() {
        return this._toggle?.locked !== false;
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
        if (this._revealed && this._nm.active()?.id !== this._revealed.id)
            this._revealed = null;
        this._syncPolling();
        this._showMenu();
    }

    // @force: even where the model is the one shown before (the switch was turned, and the answer is no)
    _showMenu(force = false) {
        if (!this._toggle)
            return;
        const active = this._nm.active();
        const shown = active ?? this._newest();
        const locked = this._locked;
        const revealed = locked ? null : this._revealed;
        const model = {locked, ssid: shown?.ssid ?? null, on: !!active, devices: active ? this._clients : null,
            secured: !locked && !!shown?.secured, revealed: !!revealed, password: revealed?.password ?? null, qr: null};
        if (!locked && active?.ssid) {
            if (revealed)
                model.qr = wifiQrText({ssid: active.ssid, password: revealed.password});
            else if (!active.secured)
                model.qr = wifiQrText({ssid: active.ssid});
        }
        const key = JSON.stringify(model);
        if (!force && key === this._lastMenu)
            return;
        this._lastMenu = key;
        this._toggle.setMenu(model);
    }

    _menuOpened(open) {
        this._menuOpen = open;
        if (!open)
            this._forget();
        this._syncPolling();
        this._showMenu();
    }

    // the password that shows and one still being read
    _forget() {
        this._revealToken++;
        this._revealed = null;
    }

    _lockChanged() {
        if (this._locked)
            this._forget();
        this._showMenu();
    }

    _settings() {
        if (this._locked)
            console.log('Atoll: hotspot: Settings not opened on the lock screen');
        else
            this._openSettings();
    }

    // "Show password": the password is read when the switch goes on and dropped when it goes off, the menu closes, the
    // hotspot goes down or the screen locks; on the lock screen it is not read
    _reveal(shown) {
        const token = ++this._revealToken;
        const active = this._nm.active();
        if (!shown || !active?.secured || this._locked) {
            this._revealed = null;
            this._showMenu(true);
            return;
        }
        this._nm.password(active.id).then(password => {
            if (!password)
                throw new Error('none stored');
            if (token !== this._revealToken || this._locked || this._nm.active()?.id !== active.id)
                return;
            this._revealed = {id: active.id, password};
            this._showMenu(true);
        }).catch(e => {
            console.error(`Atoll: hotspot: password not read: ${e.message ?? e}`);
            if (token === this._revealToken) {
                this._revealed = null;
                this._showMenu(true);
            }
        });
    }

    _syncPolling() {
        const want = this._menuOpen && !!this._nm.active();
        if (want && !this._polling) {
            this._polling = {cancel: null};
            this._pollClients();
        } else if (!want && this._polling) {
            this._stopPolling();
            this._showMenu();
        }
    }

    _pollClients() {
        const token = ++this._clientsToken;
        const polling = this._polling;
        this._nm.clients().catch(() => null).then(count => {
            if (token !== this._clientsToken || this._polling !== polling)
                return;
            this._clients = count;
            this._showMenu();
            polling.cancel = this._later(CLIENTS_POLL_MS, () => {
                polling.cancel = null;
                this._pollClients();
            });
        });
    }

    _stopPolling() {
        this._polling?.cancel?.();
        this._polling = null;
        this._clientsToken++;
        this._clients = null;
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
            console.log('Atoll: hotspot: none set up yet: Settings\' Wi-Fi page');
            this._settings();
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
        this._stopPolling();
        this._forget();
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
