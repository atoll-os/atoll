# Spike: phase 2 of the collapsible shade (#115)

Wegwerf-Code zu `atoll/docs/plans/shade-collapse.md` (Decision 1, Phase 2, Risks). Kein PR, kein Merge.

## Wie gemessen

- `spike.js` ist ein Automationsskript für eine headless GNOME Shell (`--mode=atoll`, 360x780, Chassis
  handset, virtueller Touchscreen), gestartet über `atoll/tests/headless-shell.sh` wie
  `quicksettings-pull.sh`. `spike.sh` ruft es auf, `podman.sh` in `debian:sid` (amd64) mit dem gebauten
  GNOME Shell Mobile.
- Binary: `atoll-mobile-shell_51.2.mobile.8-0+atoll10_amd64.deb` (gnome-shell-mobile `6156f2999`).
  JS darüber per `G_RESOURCE_OVERLAYS` aus `git archive d26b77a34 js` = dem `SHELL_COMMIT` von
  `atoll/mobile-shell/build.sh`. Zwischen den beiden Commits ändert sich unter `src/` und `data/` nur
  `_login-lock.scss`; gemessen wurde also der JS-Stand des gepinnten Commits.
- Befehl:

  ```sh
  git -C /var/tmp/gsm-fork archive d26b77a34 js | tar x -C /var/tmp/shadespike-x
  sh atoll/spike/shade-collapse/podman.sh /var/tmp/shtest/atoll-mobile-shell_51.2.mobile.8-0+atoll10_amd64.deb \
      /var/tmp/shadespike-x/js
  ```

- Ergebnis des letzten Laufs (2026-12-19): `GNOME Shell 51.2.mobile.8`, `ALL PASSED`, keine
  `JS ERROR`/`CRITICAL` im Log. `PASS`/`FAIL` sind Prüfungen, `INFO` reine Messwerte.

## F: Private Felder

| Feld im Plan | Gefunden | Anmerkung |
| --- | --- | --- |
| `menu._grid` | ja, `St.Widget` | |
| `menu._innerBox` | ja, `St.BoxLayout` | Kinder: `_panelBox`, `_grid`, `_messageList` |
| `menu._messageList` | ja, `CalendarMessageList` | |
| `menu._panGesture` | ja, `Clutter.PanGesture` auf `menu._boxPointer` | |
| `menu._overlay` | ja, `Clutter.Actor`, Kind von `menu.actor` | **nicht** der Placeholder |
| Placeholder | `menu._grid.layout_manager._overlay` | heißt im Layout `_overlay`, ist aber ein eigener `Clutter.Actor` im Grid, per `BindConstraint` so hoch wie `menu._overlay`. `placeholder === menu._overlay` → `false` |
| Pan-Geste der Liste | kein Feld | auf `menu._messageList._scrollView` (nicht auf `_messageList`), siehe Q3 |
| `QuickSettingsLayout` | nicht exportiert | erreichbar als `menu._grid.layout_manager.constructor` |
| Layout-Properties | `nColumns`, `row_spacing`, `column_spacing` | kommen aus dem Stylesheet (`style-changed`); vor dem ersten Öffnen stand `n-columns 1`, offen ergab das Grid 2 Spalten |

Die Shape-Prüfung muss also den Placeholder als `_grid.layout_manager._overlay` suchen und die Liste
über `_messageList._scrollView`. Zusätzlich gebraucht: `_boxPointer`.

## Q1: Die vier Handler von `menu._panGesture` blocken

**Ja.** `GObject.signal_handler_find(g, {signalId: name})` findet die vier gebundenen Handler
(`recognize`, `pan-update`, `end`, `cancel`), `signal_handler_block` schaltet sie ab, eigene Handler auf
derselben Geste laufen, `signal_handler_unblock` gibt sie zurück.

Gemessen: Baseline schließt ein Wisch nach oben das Sheet. Geblockt bleibt es offen
(`box.translation_y 0`), die eigenen Handler sahen `recognize 1, pan-update 19, end 1, cancel 0,
dy -370, velocity -1.21`. Nach Unblock dieselben Handler-IDs, der Wisch schließt wieder.

```js
const g = menu._panGesture;
const signals = ['recognize', 'pan-update', 'end', 'cancel'];
const ids = signals.map(s => GObject.signal_handler_find(g, {signalId: s}));
if (ids.some(id => !id)) throw new Error('shape: _panGesture handlers');
ids.forEach(id => GObject.signal_handler_block(g, id));
const own = [
    g.connect('recognize', () => { /* Richtung wählen */ }),
    g.connect('pan-update', gesture => { /* gesture.get_delta().get_y() */ }),
    g.connect('end', gesture => { /* gesture.get_velocity().get_y() */ }),
    g.connect('cancel', () => {}),
];
// disable():
own.forEach(id => g.disconnect(id));
ids.forEach(id => GObject.signal_handler_unblock(g, id));
```

Einschränkung: `signal_handler_find` liefert den ersten Handler des Signals. Das ist der der Shell nur,
solange niemand vorher eine andere Verbindung auf diese Geste legt; heute hat jedes Signal genau einen.
Zum Weiterverwenden der Shell-Logik beim Schließen aus „collapsed“ kann der eigene Handler
`menu._panBegin/_panUpdate/_panEnd` direkt aufrufen.

## Q2: Layout-Manager von `menu._grid` live tauschen

**Ja, mit einer Bedingung:** die `column-span`-Werte überleben den Tausch **nicht**. `LayoutMeta`
gehört zum Layout-Manager; nach dem Zurücktauschen ohne Wiederherstellung waren alle Spans `1`
(vorher `[1,2,2,2,2,1,…,1,-1]`). Also vor dem Tausch lesen, ins eigene Meta schreiben und beim
Zurücktauschen wieder setzen. Danach stimmt alles wieder (2 Spalten, gleiche Spans).

Placeholder und Overlay: Mit einem eigenen Layout (3 Spalten zum Sichtbarmachen), das den Placeholder
alloziert und unter der Zeile eines offenen Menüs dessen Höhe freilässt, sitzt das Menü wie bei der
Shell direkt unter der Kachel (Kachel unten 94, Menü oben 93), die nächste Zeile rückt um 200 px (=
Placeholder-Höhe). Gleiche Werte vor, während und nach dem Tausch; der Placeholder bleibt Kind des Grids
und `_overlay` des Shell-Layouts. Das Menü-Actor bleibt Kind von `menu._overlay`.

```js
const grid = menu._grid;
const shellLayout = grid.layout_manager;
const placeholder = shellLayout._overlay;
const spans = new Map(grid.get_children().map(c => [c, shellLayout.get_child_meta(grid, c).column_span]));
const own = new ShadeLayout(placeholder);      // vfunc_get_child_meta_type() → Meta mit 'column-span'
grid.layout_manager = own;
for (const [c, s] of spans) own.child_set_property(grid, c, 'column-span', s);
// disable():
const back = new Map(grid.get_children().map(c => [c, own.get_child_meta(grid, c).column_span]));
grid.layout_manager = shellLayout;
for (const [c, s] of back) shellLayout.child_set_property(grid, c, 'column-span', s);
```

Achtung: Ein Item, das während des Tauschs per `addItem()`/`insertItemBefore()` dazukommt, schreibt
seinen Span über `menu._grid.layout_manager.child_set_property` — also ins eigene Meta. Darum die
Spans beim Zurücktauschen aus dem eigenen Meta lesen (wie oben), nicht aus der Kopie vom Start.
Das eigene Layout in `spike.js` (`SpikeLayout`, `SpikeMeta`) ist das funktionierende Beispiel.

## Q3: Pan-Geste der Benachrichtigungsliste

**Ja, auffindbar und abschaltbar**, aber nicht auf `_messageList`, sondern auf
`_messageList._scrollView`, und dort sind **zwei** `Clutter.PanGesture`:

- `"StScrollView pan"`: die eigene von `StScrollView`, ohne `may-recognize`-Handler. Seit
  `375f0994c` ist `enable_touch_scrolling: false`. **Nicht anfassen:** in einem ersten Lauf wurde sie
  statt der richtigen umgeschaltet, das gab 14× `St-CRITICAL pan_update_cb: assertion
  'priv->touch_scroll' failed`.
- ohne Namen, mit `may-recognize`- und `pan-update`-Handler: die der Liste.

Gemessen mit 20 Benachrichtigungen (Liste 436 px hoch, Inhalt 2159): aktiv scrollt ein Wisch nach oben
die Liste um 248 px, das Sheet bleibt offen. Mit `enabled = false` scrollt derselbe Wisch nicht
(`adj 0`), **er geht an die Pan-Geste des Sheets und schließt es**. Wieder aktiv: scrollt wieder 248 px.
Das ist genau der Durchgriff, den der Plan für „expanded: push up auf der Liste kollabiert“ braucht —
mit den eigenen Handlern aus Q1 wird daraus Kollabieren statt Schließen.

```js
const sv = menu._messageList._scrollView;
const listPan = sv.get_actions().filter(a => a instanceof Clutter.PanGesture &&
    a.name !== 'StScrollView pan' && GObject.signal_handler_find(a, {signalId: 'may-recognize'}) > 0);
if (listPan.length !== 1) throw new Error('shape: the list\'s pan gesture');
listPan[0].enabled = expansion < 1;   // disable(): enabled = true
```

Die Erkennung hängt an zwei Merkmalen (kein Name, hat `may-recognize`). Robust wäre der Seam aus
Decision 1 (die Geste als Feld); nötig ist er nach dieser Messung nicht.

## Q4: Annahmen des Plans

**Langes Drücken auf einen Toggle → `popup-menu`? Nein.** 1,5 s Touch-Druck auf einen
`QuickMenuToggle`: `popup-menu 0`, `clicked 1`, Menü zu. Auf „Dark Style“ (`QuickToggle`):
`popup-menu 0`, `clicked 1`, **der Toggle schaltete um** (`false → true`). Im Code: `StButton` erkennt
über seinen `ClutterClickGesture` (`src/st/st-button.c`), der auch nach langem Druck beim Loslassen
klickt; `popup-menu` sendet `StWidget` nur bei Menü-Taste oder Shift+F10 (`st-widget.c`), ein
Long-Press-Pfad dorthin existiert im Fork nicht. Gegenprobe: Menü-Taste auf dem
fokussierten Toggle → `popup-menu 1`, Menü offen. Folge für den Plan (Decision 2, „A menu never opens
over the collapsed row“): die Stand-ins brauchen einen eigenen `Clutter.LongPressGesture`; `popup-menu`
bleibt nur der Weg für die Tastatur. Ob der Klick nach dem Long-Press unterdrückt wird, klärt der
Stand-in-Code (der Stand-in ist ein eigenes Actor, nicht der Toggle).

**Lautstärke-Slider behält sein Ausgabe-Menü? Ja.** Grid hat `OutputStreamSlider`, `InputStreamSlider`,
`BrightnessItem`. Der `OutputStreamSlider` hat ein `QuickToggleMenu` mit `PopupMenuSection` (Geräte),
Trenner und „Sound Settings“, sein Menü-Actor liegt in `menu._overlay`. Headless ohne Audiogeräte:
`devices 0`, `menuEnabled false`, Slider unsichtbar — dass sich das Menü mit zwei Ausgängen öffnet,
ist hier nicht gemessen (#55).

**gnome-shell im Debian-CI-Zweig:** `.github/workflows/ci.yml` installiert `gnome-shell` aus
`debian:sid` (Job ohne GNOME Shell Mobile). `apt-cache policy` im `debian:sid`-Image (arm64, wie die
CI-Runner) am 2026-12-19: `gnome-shell 51.0-4+b1`, `mutter 51.0-3`, `gjs 1.90.1-1`. Nicht gemessen:
ob Phase 1 dort hält (kein Lauf gegen Debians Shell in diesem Spike).

**Power-Key-Test (#145):** nicht Teil dieses Spikes.

## Empfehlung

**Erste Wahl aus Decision 1 trägt**, kein Fallback, kein Seam nötig:

- Geste des Sheets: Handler blocken und eigene verbinden (Q1).
- Grid: eigener Layout-Manager, mit Kopieren der `column-span` hin und zurück (Q2).
- Liste: Geste über `_scrollView.get_actions()` finden, die unbenannte mit `may-recognize` (Q3).

Änderungen am Plan: Shape-Prüfung mit den Pfaden aus F; `column-span` beim Zurücktauschen aus dem
eigenen Meta zurückschreiben; Long-Press der Stand-ins per eigenem `LongPressGesture` statt `popup-menu`.
