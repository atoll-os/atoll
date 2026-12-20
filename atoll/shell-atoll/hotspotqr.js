// The Hotspot menu's QR code (hotspot.js's wifiQrText is what it carries): pixels from GNOME's libgnome-qr (GnomeQR,
// the typelib the shell image carries), so no encoder of our own. Without the typelib
// there is no code and the menu shows none.
let GnomeQR = null;
try {
    GnomeQR = (await import('gi://GnomeQR?version=4.0')).default;
} catch (e) {
    console.error(`Atoll: hotspot: no QR codes: ${e.message ?? e}`);
}

// {bytes: GLib.Bytes of RGBA pixels, size: the width and height} of the code for @text, at least @minSize pixels wide
// (a whole number of pixels per block, so it can come out larger), or null
export function qrPixels(text, minSize = 200) {
    if (!GnomeQR)
        return null;
    try {
        const [bytes, size] = GnomeQR.generate_qr_code_sync(text, minSize, null, null, GnomeQR.PixelFormat.RGBA_8888,
            GnomeQR.EccLevel.MEDIUM, null);
        return {bytes, size};
    } catch (e) {
        // never the text: it holds the password
        console.error(`Atoll: hotspot: QR code not made: ${e.message ?? e}`);
        return null;
    }
}
