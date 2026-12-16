// The top bar's icon while the microphone or the camera is blocked for every app (privacy.js decides what is
// blocked): GNOME's own privacy indicator, as the shell draws it for the camera in use (js/ui/status/camera.js): an
// icon in the top bar with the shell's "privacy-indicator" style, which draws it in the shell's privacy colour.
//
// GNOME Shell has no icon for a blocked microphone (its own shows one for a muted microphone, which is a different
// thing: the microphone is muted, not blocked for every app), so this brings Adwaita's own "microphone-disabled" and
// "camera-disabled" icons. The camera in use is GNOME's own, and is not touched here.
import {SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class PrivacyIndicator {
    constructor() {
        this._indicator = new SystemIndicator();
        this._icon = this._indicator._addIndicator();
        this._icon.icon_name = 'microphone-disabled-symbolic';
        this._icon.add_style_class_name('privacy-indicator');
        this._icon.visible = false;
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    // micOff: the microphone is blocked for every app; cameraOff: the camera is
    setState({micOff, cameraOff}) {
        // the camera is GNOME's own to show (the camera in use); here the camera that is blocked for every app
        this._icon.icon_name = micOff ? 'microphone-disabled-symbolic' : 'camera-disabled-symbolic';
        this._icon.visible = micOff || cameraOff;
    }

    destroy() {
        this._indicator.quickSettingsItems.forEach(item => item.destroy());
        this._indicator.destroy();
    }
}
