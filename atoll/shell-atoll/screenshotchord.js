// Android's screenshot chord: volume down and power pressed within 150 ms of each other, in either order, take one
// screenshot, and neither key does anything of its own. gsd-media-keys would blank the screen on the power key and
// change the volume on the other, and it hears of a key only after the shell forwards it, so a lone power or volume
// down press is held back for the combine window and then forwarded. Every other key never comes here (the glue,
// screenshotchordkeys.js, passes them at once). Where no screenshot may be taken (the screen off, so the press wakes
// it; the lock screen with its PIN pad; a system prompt such as the keyring's) a key goes on at once and starts no
// chord. The decision is this class, with the clock, that test and the shot handed in (tests/screenshotchord-test.js).
export const COMBINE_MS = 150;

export class ScreenshotChord {
    // allowed () => a screenshot may be taken now; shoot () => takes the screenshot;
    // setTimer (ms, callback) => id; clearTimer (id)
    constructor({allowed, shoot, setTimer, clearTimer}) {
        this._allowed = allowed;
        this._shoot = shoot;
        this._setTimer = setTimer;
        this._clearTimer = clearTimer;
        this._held = null;              // {kind, pass, timer}: the first key, waiting for the other
    }

    // kind: 'power' | 'volumedown'; pass(): forwards this press to gsd-media-keys, once and now or later, or not at all
    press(kind, pass) {
        if (!this._allowed()) {
            this._flush();
            pass();
            return;
        }
        const first = this._held;
        if (first && first.kind !== kind) {
            this._clearTimer(first.timer);
            this._held = null;
            this._shoot();
            return;
        }
        this._flush();
        const held = {kind, pass, timer: 0};
        held.timer = this._setTimer(COMBINE_MS, () => {
            this._held = null;
            pass();
        });
        this._held = held;
    }

    // the waiting key goes on to gsd-media-keys now
    _flush() {
        const held = this._held;
        if (!held)
            return;
        this._clearTimer(held.timer);
        this._held = null;
        held.pass();
    }

    // a key still waiting is forwarded rather than lost
    destroy() {
        this._flush();
    }
}
