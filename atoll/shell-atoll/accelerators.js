// One wrap of the shell's way to gsd-media-keys, shared by everything that takes a key before gsd hears of it. GNOME
// Shell sends a grabbed accelerator through shellDBus.js's _emitAcceleratorActivated(); two parts that each wrapped
// that method restored it by deleting it, and the one that was disabled first took the other's wrap with it. Here the
// filters run in the order they were added (`first` puts one before those already there), each as
// `filter(action, device, timestamp, pass)`: pass() hands the key on to the next filter and at the end to
// gsd-media-keys, now or later (the screenshot chord holds a key back for 150 ms), or never when the filter took the
// key. The last filter removed puts the shell's own method back.
// No shell imports, so tests/screenshotchord-test.js runs it on gjs alone with a stand-in service.
const hooks = new WeakMap();    // service => {filters, original}

// returns the remove function, or null where the service has no such method
export function addAcceleratorFilter(service, filter, {first = false} = {}) {
    let hook = hooks.get(service);
    if (!hook) {
        const original = service?._emitAcceleratorActivated;
        const own = !!service && Object.hasOwn(service, '_emitAcceleratorActivated');
        if (typeof original !== 'function')
            return null;
        hook = {filters: [], original, own};
        hooks.set(service, hook);
        service._emitAcceleratorActivated = function (action, device, timestamp) {
            // the chain as it is at the press: a key passed on later goes through the same filters after the one that
            // held it, whatever was added or removed meanwhile
            const filters = [...hook.filters];
            const run = i => {
                const next = filters[i];
                if (next)
                    next(action, device, timestamp, () => run(i + 1));
                else
                    hook.original.call(this, action, device, timestamp);
            };
            run(0);
        };
    }
    if (first)
        hook.filters.unshift(filter);
    else
        hook.filters.push(filter);
    return () => {
        const at = hook.filters.indexOf(filter);
        if (at < 0)
            return;
        hook.filters.splice(at, 1);
        if (hook.filters.length === 0) {
            if (hook.own)
                service._emitAcceleratorActivated = hook.original;
            else
                delete service._emitAcceleratorActivated;
            hooks.delete(service);
        }
    };
}
