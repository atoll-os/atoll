// The expanded shade's tiles in pages, side by side, with the dots under them (plan: docs/plans/shade-collapse.md,
// phase 3, #115). Used by shadecollapse.js: its ShadeLayout places the tiles by page; this file holds the page maths and
// ShadePager, the part the gesture, the dots and the animation belong to.
//
// A page holds up to four rows in portrait and two in landscape. Sideways pans change the page, never the vertical ones:
// every vertical movement on the shade already has a meaning (expand, collapse, close, scroll the notifications).
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {PageIndicators} from 'resource:///org/gnome/shell/ui/pageIndicators.js';

import {touchButton} from './shadebutton.js';

export const ROWS_PORTRAIT = 4;
export const ROWS_LANDSCAPE = 2;
// a sideways release faster than this (px/ms) goes on to the next page in its direction
const PAGE_FLICK = 0.5;

// rows of tiles one page holds on a screen WIDTH x HEIGHT
export function rowsPerPage(width, height) {
    return width > height ? ROWS_LANDSCAPE : ROWS_PORTRAIT;
}

// ROWS cut into pages of PER rows (at least one page, also with no rows)
export function paginate(rows, per) {
    const size = Math.max(1, per);
    const pages = [];
    for (let i = 0; i < rows.length; i += size)
        pages.push(rows.slice(i, i + size));
    return pages.length ? pages : [[]];
}

// Where a released pan settles: the page to go to, from POS (a fraction of a page, 0 the first), released at VELOCITY
// (px/ms, the finger moving left negative). A flick goes one page on from where the finger was, never two; a slow release
// goes to the nearest page.
export function settlePage(pos, velocity, count) {
    let target = Math.round(pos);
    if (velocity < -PAGE_FLICK)
        target = Math.floor(pos) + 1;
    else if (velocity > PAGE_FLICK)
        target = Math.ceil(pos) - 1;
    return Math.clamp(target, 0, Math.max(0, count - 1));
}

export class ShadePager {
    // @grid: the quick settings' grid (the gesture's actor); @onPos(pos): the layout should place the pages at POS;
    // @animate(from, to, velocity, apply, done): the shade's animation helper
    constructor({grid, onPos, animate, onEdit, gettext}) {
        this._grid = grid;
        this._onPos = onPos;
        this._animate = animate;
        this.pos = 0;
        this.count = 1;
        this._pan = null;

        this.dots = new PageIndicators(Clutter.Orientation.HORIZONTAL);
        this.dots.y_align = Clutter.ActorAlign.CENTER;
        this.dots.visible = false;
        this.dots.x_expand = true;
        this._dotsId = this.dots.connect('page-activated', (_d, page) => this.goTo(page));
        // the row in the grid: the layout puts it under the tiles, and shows it with more than one page
        // the dots in the middle of the shade, whatever stands beside them
        this.row = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true});
        this.row.add_child(this.dots);
        // the edit button, at the trailing end under the tiles it edits; not over the lock screen
        this.editButton = touchButton({iconName: 'document-edit-symbolic', accessibleName: gettext('Edit Quick Settings')});
        this.editButton.x_expand = true;
        this.editButton.x_align = Clutter.ActorAlign.END;
        this._editId = this.editButton.connect('clicked', () => onEdit());
        this.row.add_child(this.editButton);
        const locked = () => (this.editButton.visible = !Main.sessionMode.isLocked);
        locked();
        this._sessionId = Main.sessionMode.connect('updated', locked);
        this._editing = false;
        this._expanded = false;

        this.gesture = new Clutter.PanGesture({pan_axis: Clutter.PanAxis.X, enabled: false});
        this._ids = [
            this.gesture.connect('recognize', () => this._begin()),
            this.gesture.connect('pan-update', g => this._update(g)),
            this.gesture.connect('end', g => this._end(g)),
            this.gesture.connect('cancel', () => this._cancel()),
        ];
        // an actor takes part in the touch events only when it is reactive
        this._wasReactive = grid.reactive;
        grid.reactive = true;
        grid.add_action(this.gesture);
    }

    get page() {
        return Math.round(this.pos);
    }

    // the layout found COUNT pages
    setCount(count) {
        if (count === this.count)
            return;
        this.count = count;
        this.dots.setNPages(count);
        this.dots.visible = count > 1;
        this._syncGesture();
        if (this.pos > count - 1)
            this._set(count - 1);
        this.dots.setCurrentPosition(this.pos);
    }

    // in the edit mode the page gesture is off
    setEditing(editing) {
        this._editing = editing;
        this._syncGesture();
    }

    // and collapsed too: the row is not paged
    setExpanded(expanded) {
        if (expanded === this._expanded)
            return;
        this._expanded = expanded;
        this._syncGesture();
    }

    // the dots at POS while the shade itself moves the pages (collapsing from another page than the first)
    showPos(pos) {
        this.dots.setCurrentPosition(pos);
    }

    _syncGesture() {
        this.gesture.enabled = this.count > 1 && this._expanded && !this._editing;
    }

    _set(pos) {
        this.pos = pos;
        this.dots.setCurrentPosition(pos);
        this._onPos(pos);
    }

    // to PAGE, animated unless the animations are off
    goTo(page, velocity = 0) {
        this._stop?.();
        const target = Math.clamp(page, 0, Math.max(0, this.count - 1));
        this._stop = this._animate(this.pos, target, velocity, pos => this._set(pos), () => {
            this._stop = null;
        });
    }

    // back to the first page at once: the shade opens on it
    reset() {
        this._stop?.();
        this._stop = null;
        this._pan = null;
        if (this.pos !== 0)
            this._set(0);
    }

    _direction() {
        return this._grid.text_direction === Clutter.TextDirection.RTL ? -1 : 1;
    }

    _begin() {
        this._stop?.();
        this._stop = null;
        this._pan = {};
    }

    _update(gesture) {
        if (!this._pan)
            return;
        const dx = gesture.get_delta().get_x() * this._direction();
        const width = this._grid.width || 1;
        this._set(Math.clamp(this.pos - dx / width, 0, Math.max(0, this.count - 1)));
    }

    _end(gesture) {
        if (!this._pan)
            return;
        this._pan = null;
        const velocity = gesture.get_velocity().get_x() * this._direction();
        this.goTo(settlePage(this.pos, velocity, this.count), velocity);
    }

    _cancel() {
        if (!this._pan)
            return;
        this._pan = null;
        this.goTo(Math.round(this.pos));
    }

    destroy() {
        this._stop?.();
        this._stop = null;
        this._ids.forEach(id => this.gesture.disconnect(id));
        this._grid.remove_action(this.gesture);
        this._grid.reactive = this._wasReactive;
        this.dots.disconnect(this._dotsId);
        this.editButton.disconnect(this._editId);
        Main.sessionMode.disconnect(this._sessionId);
        this.row.destroy();
    }
}
