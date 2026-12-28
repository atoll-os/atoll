// SPDX-FileCopyrightText: The Atoll authors
// SPDX-License-Identifier: MIT
// video-display.sh's window: plays VIDEO_FILE. SIGUSR1 prints what its frames are and puts a blue page in its place,
// SIGUSR2 makes that white and
// opens a red menu on it. Prints "ready" when the video plays.
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GLibUnix from 'gi://GLibUnix';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

const app = new Gtk.Application({application_id: 'test.atoll.VideoDisplay'});

app.connect('activate', () => {
    const css = new Gtk.CssProvider();
    css.load_from_string('.blue { background: #00f; } .white { background: #fff; } popover > contents { background: #f00; }');
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_USER);

    const win = new Gtk.ApplicationWindow({application: app, title: 'video-display', decorated: false});
    let video = Gtk.MediaFile.new_for_file(Gio.File.new_for_path(GLib.getenv('VIDEO_FILE')));
    video.loop = true;
    win.child = new Gtk.Picture({paintable: video, content_fit: Gtk.ContentFit.FILL});
    win.maximize();
    win.present();
    video.play();

    const wait = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
        if (video.error)
            print(`error ${video.error.message}`);
        if (video.timestamp < 500000)
            return GLib.SOURCE_CONTINUE;
        print('ready');
        return GLib.SOURCE_REMOVE;
    });

    let page = null;
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, 10, () => {
        print(`frame ${video.get_current_image().constructor.$gtype.name}`);
        page = new Gtk.Box({css_classes: ['blue']});
        win.child = page;
        // The last frame goes with the last reference to the video and to its image, and gjs needs more than one round
        video = null;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            System.gc();
            return GLib.SOURCE_CONTINUE;
        });
        return GLib.SOURCE_CONTINUE;
    });
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, 12, () => {
        page.css_classes = ['white'];
        const menu = new Gtk.Popover({
            child: new Gtk.Box({width_request: 200, height_request: 200}),
            has_arrow: false,
            pointing_to: new Gdk.Rectangle({x: 200, y: 200, width: 1, height: 1}),
        });
        menu.set_parent(page);
        menu.popup();
        return GLib.SOURCE_CONTINUE;
    });
});

app.run([]);
