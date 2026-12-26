# gtk4 4.24.1+ds-1+atoll4

Debian's gtk4 4.24.1+ds-1 and nine patches.

| Patch | What it does |
| --- | --- |
| `0001-texthandle-keep-a-dragged-handle-under-the-finger.patch` | the handle of a text cursor, and of both ends of a selection, stays under the finger that drags it |
| `0002-texthandle-take-touches-in-limit-events-widgets.patch` | the handles work inside a widget with `limit-events`, such as an `AdwDialog` |
| `0003-text-keep-the-handles-in-order-of-the-text.patch` | each handle moves its own end of the selection, wherever the insert mark is |
| `0004-text-keep-the-handles-while-the-bubble-is-open.patch` | the handles stay while the bubble with Copy and Paste is open; the bubble is above the selection |
| `0005-textview-keep-a-word-selected-by-a-double-tap.patch` | a word tapped twice in a `GtkTextView` stays selected when the finger is let go |
| `0006-texthandle-go-above-the-line-without-room-below.patch` | a handle with no room below its line is above it, upside down, and can be taken there |
| `0007-text-put-the-handles-at-the-ends-of-rtl-text.patch` | in right-to-left text the handles are at the ends of the selection, not inside of it |
| `0008-text-no-osk-while-keys-are-only-intercepted.patch` | a search entry that only takes what is typed elsewhere in its window asks for no on-screen keyboard (`INHIBIT_OSK`) |
| `0009-media-give-gstreamer-gtks-egl-display.patch` | an app that draws with OpenGL can still draw after a video in it is gone |

## Why

The handle went from character to character: it stood still while the finger moved on, and then jumped. At the edge between two
lines the cursor went back and forth. Measurements are in [#279](https://github.com/atoll-os/atoll/issues/279), with a second
change, to GDK's touch events, that is left out here.

A selection could often not be adjusted by its handles. In a dialog of libadwaita they never saw the finger, and the text below
took it. When the insert mark was at the end of the selection, each handle moved the other end. After a tap on a handle both were
gone, because the bubble it opens hid them. And a text that cannot be edited dropped a word tapped twice as soon as the finger was
let go. [#299](https://github.com/atoll-os/atoll/issues/299) has the measurements.

For a text at the lower edge of the screen, or right above the on-screen keyboard as in a chat, the handles were behind the edge
or behind the keys, and could not be taken. Now the compositor turns them over. Where the keyboard starts it only knows with
`atoll-mobile-shell` `+atoll19` or newer ([#292](https://github.com/atoll-os/atoll/pull/292)); with an older one, or another
shell, only the edge of the screen counts.

A search entry can take what is typed anywhere in its window (`key-capture-widget`). It then has the input method's focus while a
row or a button has the real one, and the compositor could not tell. The on-screen keyboard came up where nobody was to type (the
places in Weather, the contacts in Calls), and stayed after a search (Software, Contacts). GNOME Shell keeps its keyboard away from
a focus with the hint `INHIBIT_OSK`; `shell@atoll`'s `oskfocus.js` looks at it too.

Settings stood still or crashed after its Mouse page, which plays videos, was left. GStreamer ended the EGL display that GTK
draws with when the last frame was freed ([#357](https://github.com/atoll-os/atoll/issues/357)). It concerns every app that plays
a video through GTK and draws with OpenGL; both phones draw with Vulkan.

## No pin

Unlike the other sets, this one is not in `atoll/archive/atoll-builds.pref`. `+atoll4` sorts after Debian's 4.24.1+ds-1, so apt
installs it. Any newer version of Debian's replaces it, a rebuild (`+b1`) too. More than 200 packages of sid need libgtk-4-1, and
a pin would keep back those that need a newer one, and Debian's security fixes. Without it a phone at most loses the patch for a
while. The weekly security watch opens an issue when that has happened. For the same reason it is not in
`atoll/image/archive-builds.atoll`, which would fail the image then.

All packages of the source belong into the archive together: libgtk-4-dev needs libgtk-4-1 in exactly its version. The set is
built for arm64 and amd64.

## Upstream

Not filed; [#279](https://github.com/atoll-os/atoll/issues/279) is the text for the first patch, [#299](https://github.com/atoll-os/atoll/issues/299) for 0002 to 0007. Whether a newer GTK has it fixed was not looked
at. Drop this set once Debian's GTK passes the tests below.

### Upstream (GTK, file by hand): the on-screen keyboard is asked for without a commit

`gtk_im_context_wayland_activate_osk_with_event()` (`gtk/gtkimcontextwayland.c`) sends `show_input_panel` and no `commit`.
text-input-v3 says of `commit` that it "must be issued after any changes to apply them". mutter 51.0 keeps the request until the
next commit, and none comes while nothing is typed: a tap into a field opens no
keyboard. mutter-mobile opens it at once, so our phones are not affected, and no patch here changes it.

`WAYLAND_DEBUG=client` of GTK 4.24.1, a finger on an entry. The commit when it goes down is for the focus; the request follows
when it lifts, and the next commit is 1.2 s later, when the test takes the focus away:

```
[22:16:36.405971] wl_touch#7.down(2, 124313016, wl_surface#42, 288, 200.00000000, 131.00000000)
[22:16:36.406287]  -> zwp_text_input_v3#53.set_cursor_rectangle(125, 115, 0, 32)
[22:16:36.406294]  -> zwp_text_input_v3#53.commit()
[22:16:36.407362] zwp_text_input_v3#53.done(3)
[22:16:36.465858] wl_touch#7.up(3, 124313077, 288)
[22:16:36.465990]  -> zwp_text_input_v3#53.show_input_panel()
[22:16:37.666029]  -> zwp_text_input_v3#53.disable()
[22:16:37.666032]  -> zwp_text_input_v3#53.commit()
```

A `zwp_text_input_v3_commit()` after the request should be enough; not tried. `textintercept.sh` opens the keyboard itself with
GNOME's shell for this reason.

### Upstream (GTK, file by hand): a video that goes ends EGL for the whole app

`gtk_gst_sink_initialize_gl()` (`gtk/media/gtkgstsink.c`) gives GStreamer the `wl_display`
(`gst_gl_display_wayland_new_with_display()`). GStreamer makes a `GstGLDisplayEGL` from it. EGL returns the same `EGLDisplay` that
GTK uses, but GStreamer does not mark it as foreign, and `gst_gl_display_egl_finalize()` calls `eglTerminate()` on it. 0009 gives it
the `EGLDisplay` of GTK, as the code for X11 and Windows does already. Steps, stacks and a proof are in
[#357](https://github.com/atoll-os/atoll/issues/357).

Not in the patch: `gl_supported_platform()` (`gsk/gskrenderer.c`) does not look at the result of `gdk_gl_context_make_current()`, and
gives `strstr()` the `NULL` of `glGetString()`. That is where the app crashes.

## Test

[`atoll/patched-packages/tests/texthandle.sh`](../../../atoll/patched-packages/tests/texthandle.sh) drags the handle in a
headless GNOME Shell, with text from left to right and from right to left. The Patched packages workflow runs it on Debian's GTK,
where the handle has to jump, and on the build.
[`textselection.sh`](../../../atoll/patched-packages/tests/textselection.sh) adjusts a selection in four cases, one for each of
the patches 0002 to 0005, and in four more at the lower edge of the screen, in an entry and a text view, in both directions, for
0006 and 0007. All have to fail with Debian's GTK. Two more cases, with the on-screen keyboard, need our shell and are not in the
workflow: `GNOME_SHELL=/opt/gnome-mobile/bin/gnome-shell sh atoll/patched-packages/tests/textselection.sh`.
[`textintercept.sh`](../../../atoll/patched-packages/tests/textintercept.sh) looks for the hint with the focus on a button, in the
entry and on the button again, for 0008; Debian's GTK never has it.
[`video-display.sh`](../../../atoll/patched-packages/tests/video-display.sh) plays a video, puts a page in its place and opens a
menu, with the renderer GTK chooses, OpenGL and Vulkan, for 0009. With Debian's GTK the first two have to fail after the video.
`atoll/tests/builds-pin.sh` has the upgrades, `atoll/tests/security-watch.sh` the issue. The first patch runs on a OnePlus 6T, the others were not yet tested on a phone.

## Licence

As the files changed: LGPL-2.0-or-later.
