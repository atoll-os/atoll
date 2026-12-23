// wordsuggestions.sh's test: shell-atoll/wordsuggestions.js on gjs alone, with the real suggest.js and word
// lists, and stand-ins for the shell's input method, keyboard (the strip) and input source manager.
//   A  language: the XKB layout's, if it is a known one; else the session's language, else English
//   B  typing "hel" fills the strip (middle button first, as GNOME's strip is filled), the best word in the middle
//   C  a tap deletes the typed word, commits the word and a space, and learns it; the words are saved per locale
//   D  a mark typed after the picked word's space goes before it ("word, ")
//   E  fields that get none: password, PIN, number, URL, e-mail, terminal, hidden text, sensitive data, no focus
//   F  between words the strip offers the next word; text selected or the cursor inside a word: nothing offered
//   G  an IBus engine's input source: the strip is left to the engine
//   H  destroy() clears the strip and lets go of the signals
//   I  the word-suggestions key off: an empty strip, live
//   L  auto-correction: a space or a mark corrects the word just typed, the strip shows it before; backspace takes it back
//      and the word is left alone from then on, as is the word as typed picked in the strip
//   M  what is never corrected: words of the lists, in any capitals, of any input source; names; words not typed in one
//      go, or that the field does not show yet; the fields of E; addresses; with the key off
//   N  two spaces become a full stop, only soon after each other and after a word; backspace; the key off
//   K  suggest.js: slips put right, the next word, learnt words; every list in words/ reads
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as suggest from '../shell-atoll/suggest.js';
import {WordSuggestions, localeFor, listedLocales} from '../shell-atoll/wordsuggestions.js';

const DIR = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const wordsDir = GLib.build_filenamev([DIR, '..', 'shell-atoll', 'words']);

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

const PURPOSES = {NORMAL: 0, ALPHA: 1, DIGITS: 2, NUMBER: 3, PHONE: 4, URL: 5, EMAIL: 6, NAME: 7, PASSWORD: 8, PIN: 9,
    TERMINAL: 10};
const HINTS = {AUTO_CAPITALIZATION: 1 << 3, HIDDEN_TEXT: 1 << 6, SENSITIVE_DATA: 1 << 7};

class FakeSignals {
    constructor() {
        this.handlers = new Map();
        this.next = 1;
    }

    connect(name, fn) {
        this.handlers.set(this.next, [name, fn]);
        return this.next++;
    }

    disconnect(id) {
        this.handlers.delete(id);
    }

    emit(name) {
        for (const [n, fn] of [...this.handlers.values()]) {
            if (n === name)
                fn();
        }
    }
}

class FakeInputMethod extends FakeSignals {
    constructor() {
        super();
        this.currentFocus = {};
        this.content_purpose = PURPOSES.NORMAL;
        this.content_hints = 0;
        this.text = '';
        this.cursor = 0;
        this.anchor = 0;
        this.calls = [];
    }

    // the field's text, cursor at its end unless told
    type(text, cursor = null) {
        this.text = text;
        this.cursor = cursor ?? [...text].length;
        this.anchor = this.cursor;
    }

    getSurroundingText() {
        return [this.text, this.cursor, this.anchor];
    }

    // what the field does with the calls: its text follows
    delete_surrounding(offset, n) {
        this.calls.push(['delete', offset, n]);
        const chars = [...this.text];
        chars.splice(this.cursor + offset, n);
        this.cursor += offset;
        this.anchor = this.cursor;
        this.text = chars.join('');
    }

    commit(str) {
        this.calls.push(['commit', str]);
        const chars = [...this.text];
        chars.splice(this.cursor, 0, ...str);
        this.cursor += [...str].length;
        this.anchor = this.cursor;
        this.text = chars.join('');
    }
}

class FakeKeyboard {
    constructor() {
        this.buttons = [];
        this.visible = false;
    }

    resetSuggestions() {
        this.buttons = [];
    }

    addSuggestion(text, callback) {
        if (this.buttons.length === 3)
            throw new Error('Tried to add more than 3 buttons');
        this.buttons.push({text, callback});
    }

    setSuggestionsVisible(v) {
        this.visible = v;
    }

    get words() {
        return this.buttons.map(b => b.text);
    }
}

const context = GLib.MainContext.default();
function until(cond, ms = 20000) {
    const end = GLib.get_monotonic_time() + ms * 1000;
    while (!cond() && GLib.get_monotonic_time() < end)
        context.iteration(false);
    return cond();
}

const dataDir = GLib.dir_make_tmp('wordsuggestions-XXXXXX');
function make(sourceId = 'us', type = 'xkb') {
    const im = new FakeInputMethod();
    const keyboard = new FakeKeyboard();
    const sources = new FakeSignals();
    sources.currentSource = {type, id: sourceId, xkbId: type === 'xkb' ? sourceId : undefined};
    const part = new WordSuggestions({wordsDir, learntDir: `${dataDir}/learnt`, inputMethod: im, keyboard,
        inputSources: sources, purposes: PURPOSES, hints: HINTS, languageNames: ['de_DE.UTF-8', 'de_DE', 'de', 'C']});
    return {part, im, keyboard, sources};
}
// the list is read in slices: until the strip has what the list gives
function settle(t, cond) {
    t.part.update();
    return until(() => (t.part.update(), cond()));
}

// ---- A ----
const listed = listedLocales(wordsDir);
check('A the lists are found', listed.includes('de') && listed.includes('en_US'), listed.join(' '));
check('A us -> en_US', localeFor('us', ['de_DE.UTF-8', 'de'], listed) === 'en_US');
check('A de+nodeadkeys -> de', localeFor('de+nodeadkeys', ['en_US.UTF-8'], listed) === 'de');
check('A an unknown layout falls back to the session language', localeFor('xx', ['de_AT.UTF-8', 'de_AT', 'de'], listed) === 'de');
check('A en_AU takes an English list', localeFor(undefined, ['en_AU.UTF-8', 'en'], listed).startsWith('en_'));
check('A a layout without a list keeps its language (the user\'s words only)', localeFor('pl', ['de_DE.UTF-8', 'de'], listed) === 'pl');
check('A nothing known -> en_US', localeFor(undefined, ['C'], listed) === 'en_US');

// ---- B, C ----
let t = make('us');
t.im.type('I want to hel');
check('B the strip fills from the typed word', await settle(t, () => t.keyboard.buttons.length > 0), t.keyboard.words.join('|'));
check('B visible', t.keyboard.visible);
const [best, ...others] = t.keyboard.words;
check('B up to three words', t.keyboard.words.length >= 1 && t.keyboard.words.length <= 3, t.keyboard.words.join('|'));
check('B they complete the typed word', t.keyboard.words.every(w => suggest.fold(w).startsWith('hel')), t.keyboard.words.join('|'));
check('B the best word is in the middle (first added)', best === suggest.placeInStrip(suggest.suggest(t.part._words.lexicon,
    t.part._words.learnt, 'hel', 'to', 3, false, {start: false}))[1]);
t.keyboard.buttons[0].callback();
check('C a tap deletes the typed word and commits the word and a space',
    JSON.stringify(t.im.calls) === JSON.stringify([['delete', -3, 3], ['commit', `${best} `]]), JSON.stringify(t.im.calls));
check('C the field has the word', t.im.text === `I want to ${best} `, t.im.text);
check('C the word is learnt', t.part._words.learnt.words.get(best) === 1);

// ---- D ----
t.im.calls.length = 0;
t.im.type(`I want to ${best} ,`);
t.part.update();
check('D a comma after the picked word goes before its space',
    JSON.stringify(t.im.calls) === JSON.stringify([['delete', -2, 2], ['commit', ', ']]) , JSON.stringify(t.im.calls));
check('D the field has "word, "', t.im.text === `I want to ${best}, `, t.im.text);

// ---- C: saved per locale ----
t.part.destroy();
const saved = GLib.build_filenamev([dataDir, 'learnt', 'learnt-en_US.json']);
check('C the learnt words are saved for the locale on destroy', GLib.file_test(saved, GLib.FileTest.EXISTS));
const json = GLib.file_test(saved, GLib.FileTest.EXISTS) ? new TextDecoder().decode(GLib.file_get_contents(saved)[1]) : '';
check('C and hold the word', json.includes(`"${best}"`), json.slice(0, 80));

// ---- E ----
t = make('us');
await settle(t, () => t.part._words.lexicon);
for (const [name, purpose, hints, focus] of [
    ['password', 'PASSWORD', 0, true], ['PIN', 'PIN', 0, true], ['number', 'NUMBER', 0, true], ['URL', 'URL', 0, true],
    ['e-mail', 'EMAIL', 0, true], ['terminal', 'TERMINAL', 0, true], ['hidden text', 'NORMAL', HINTS.HIDDEN_TEXT, true],
    ['sensitive data', 'NORMAL', HINTS.SENSITIVE_DATA, true], ['no focus', 'NORMAL', 0, false],
]) {
    t.im.content_purpose = PURPOSES[purpose];
    t.im.content_hints = hints;
    t.im.currentFocus = focus ? {} : null;
    t.im.type('hel');
    t.part.update();
    check(`E ${name}: no words, strip hidden`, t.keyboard.buttons.length === 0 && !t.keyboard.visible,
        `${t.keyboard.words.join('|')} visible=${t.keyboard.visible}`);
}
t.im.content_purpose = PURPOSES.NORMAL;
t.im.content_hints = 0;
t.im.currentFocus = {};
t.im.type('hel');
t.part.update();
check('E a plain field gets them again', t.keyboard.buttons.length > 0 && t.keyboard.visible);
t.im.text = null;
t.im.cursor = null;
t.part.update();
check('E a field that tells no text: hidden', t.keyboard.buttons.length === 0 && !t.keyboard.visible);

// ---- F ----
t = make('de');
t.im.type('Ich bin ');
check('F between words the next words are offered', await settle(t, () => t.keyboard.buttons.length > 0), t.keyboard.words.join('|'));
check('F de list in use', t.part._words.locale === 'de', t.part._words.locale);
t.im.type('hello', 2);
t.part.update();
check('F the cursor inside a word: none, strip still shown', t.keyboard.buttons.length === 0 && t.keyboard.visible);
t.im.type('hello');
t.im.anchor = 1;
t.part.update();
check('F text selected: none', t.keyboard.buttons.length === 0);
t.part.destroy();

// ---- G ----
t = make('anthy', 'ibus');
t.keyboard.addSuggestion('engine', () => {});
t.im.type('hel');
t.part.update();
check('G an IBus engine keeps the strip', t.keyboard.words.join('|') === 'engine');
t.part.destroy();

// ---- H ----
t = make('us');
await settle(t, () => t.part._words.lexicon);
t.im.type('hel');
t.part.update();
const shown = t.keyboard.buttons.length > 0;
t.part.destroy();
check('H destroy clears and hides the strip', shown && t.keyboard.buttons.length === 0 && !t.keyboard.visible);
check('H and disconnects', t.im.handlers.size === 0 && t.sources.handlers.size === 0);

// ---- I ----
{
    const settings = new FakeSignals();
    settings.value = true;
    settings.get_boolean = () => settings.value;
    const im = new FakeInputMethod();
    const keyboard = new FakeKeyboard();
    const part = new WordSuggestions({wordsDir, learntDir: `${dataDir}/learnt`, inputMethod: im, keyboard,
        purposes: PURPOSES, hints: HINTS, languageNames: ['en_US'], settings});
    im.type('hel');
    check('I key on: words', await settle({part, im, keyboard}, () => keyboard.buttons.length > 0), keyboard.words.join('|'));
    settings.value = false;
    settings.emit('changed::word-suggestions');
    check('I key off live: strip cleared and hidden', await settle({part, im, keyboard}, () => keyboard.buttons.length === 0 && !keyboard.visible));
    im.type('help');
    part.update();
    check('I key off: nothing for new text', keyboard.buttons.length === 0 && !keyboard.visible);
    part.destroy();
    check('I destroy disconnects the key', settings.handlers.size === 0);
}

// ---- K ----
{
    const read = locale => {
        const [, gz] = GLib.file_get_contents(`${wordsDir}/${locale}.txt.gz`);
        const stream = Gio.ConverterInputStream.new(Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(gz)),
            Gio.ZlibDecompressor.new(Gio.ZlibCompressorFormat.GZIP));
        const out = Gio.MemoryOutputStream.new_resizable();
        out.splice(stream, Gio.OutputStreamSpliceFlags.CLOSE_TARGET, null);
        return suggest.Lexicon.fromText(new TextDecoder().decode(out.steal_as_bytes().toArray()));
    };
    const best = (lexicon, typed, previous = null, learnt = null) =>
        suggest.suggest(lexicon, learnt, typed, previous, 3, false, {start: false})[0];
    const en = read('en_US'), de = read('de');
    for (const [slip, typed, word] of [['swapped', 'teh', 'the'], ['a double letter typed once', 'helo', 'hello'],
        ['one missing', 'becase', 'because'], ['one too many', 'thise', 'this'], ['an apostrophe', 'dont', "don't"],
        ["the list's own correction", 'acomodate', 'accommodate'], ["the list's own correction", 'andteh', 'and the']])
        check(`K a slip put right: ${slip}`, best(en, typed) === word, `${typed}: ${best(en, typed)}`);
    check('K an umlaut left out', best(de, 'schon') === 'schon' && best(de, 'naturlich') === 'natürlich', best(de, 'naturlich'));
    check('K the next word', en.followers('thank')[0] === 'you' && best(en, '', 'thank') === 'you', best(en, '', 'thank'));
    const learnt = new suggest.Learnt(null);
    const before = best(en, 'at');
    for (let i = 0; i < 3; i++)
        learnt.add('the', 'Atoll');
    check('K a word this user types comes first after its word', before !== 'Atoll' && best(en, 'ato', 'the', learnt) === 'Atoll' &&
        best(en, '', 'the', learnt) === 'Atoll', `${best(en, 'ato', 'the', learnt)}`);
    check('K and survives the file', best(en, '', 'the', new suggest.Learnt(JSON.parse(JSON.stringify(learnt)))) === 'Atoll');
    check('K learns no marks', (learnt.add('the', '!!'), !learnt.words.has('!!')));
    for (const locale of listed) {
        const words = read(locale);
        check(`K the ${locale} list reads`, words.keys.length > 10000 && words.next.size > 0 && words.letters.length > 20 &&
            words.freqs.every(f => f >= 0), `${words.keys.length} words, ${words.next.size} with next ones`);
    }
}

// ---- L, M, N ----
{
    const PREFS = ['word-suggestions', 'autocorrect', 'double-space-period'];
    let clock = 0;
    const session = async (ids, name) => {
        const settings = new FakeSignals();
        settings.on = Object.fromEntries(PREFS.map(k => [k, true]));
        settings.get_boolean = k => settings.on[k];
        const im = new FakeInputMethod();
        const keyboard = new FakeKeyboard();
        const styles = [];
        keyboard._keyboard = {_suggestions: {_buttons: [0, 1, 2].map(i => ({set_style: s => (styles[i] = s)}))}};
        const sources = new FakeSignals();
        sources.inputSources = Object.fromEntries(ids.map((id, i) => [i, {type: 'xkb', id, xkbId: id}]));
        sources.currentSource = sources.inputSources[0];
        const part = new WordSuggestions({wordsDir, learntDir: `${dataDir}/${name}`, inputMethod: im, keyboard,
            inputSources: sources, purposes: PURPOSES, hints: HINTS, languageNames: ['C'], settings, now: () => clock});
        const s = {im, keyboard, part, settings, styles, sources, late: false};
        // as oskkeys.js does it
        const put = r => {
            if (r) {
                im.delete_surrounding(-r.remove, r.remove);
                im.commit(r.text);
            }
            return !!r;
        };
        s.keys = (text, ms = 200) => {
            for (const ch of text) {
                clock += ms;
                const shown = im.text;
                if (!put(part.typed(ch)))
                    im.commit(ch);
                if (s.late)
                    Object.assign(im, {text: shown, cursor: shown.length, anchor: shown.length});
                else
                    part.update();
            }
            return im.text;
        };
        s.backspace = () => {
            if (!put(part.deleted()))
                im.delete_surrounding(-1, 1);
            part.update();
            return im.text;
        };
        // an empty field, and nothing learnt but where that is the point: what is typed twice is this user's own word
        s.fresh = (text = '', learnt = false) => {
            if (!learnt)
                part._words.learnt?.words.clear();
            part.interrupted();
            im.type(text);
            part.update();
            return s;
        };
        s.fresh().keys('x');
        check(`L ${ids.join('+')}: the lists are in`, until(() => (part.update(), part._words.lexicon &&
            part._others.size === ids.length - 1 && [...part._others.values()].every(v => v))));
        return s;
    };

    const de = await session(['de', 'us'], 'l-de'), en = await session(['us', 'de'], 'l-en');
    for (const [s, typed, want] of [
        [de, 'das ist nihct ', 'das ist nicht '], [de, 'hier udn, ', 'hier und, '], [de, 'das naturlich ', 'das natürlich '],
        [de, 'wir konnen ', 'wir können '], [de, 'Nihct ', 'Nicht '], [en, 'see teh ', 'see the '],
        [en, 'i dont ', "i don't "], [en, 'it is becase.', 'it is because.'], [en, '(teh)', '(the)'],
    ])
        check(`L ${typed}`, s.fresh().keys(typed) === want, s.im.text);

    en.fresh('see ').keys('teh');
    check('L the strip shows the correction first, then the word as typed', en.keyboard.words.slice(0, 2).join('|') === 'the|teh',
        en.keyboard.words.join('|'));
    check('L the correction alone is in bold', /bold/.test(en.styles[0]) && !/bold/.test(en.styles[1] + en.styles[2]), en.styles.join(''));
    en.keys(' ');
    check('L nothing in bold after it', !/bold/.test(en.styles.join('')), en.styles.join(''));
    check('L backspace takes it back, with the space', en.backspace() === 'see teh ', en.im.text);
    check('L and the next one deletes', en.backspace() === 'see teh', en.im.text);
    check('L the word is left alone then', en.fresh('', true).keys('see teh Teh ') === 'see teh Teh ', en.im.text);
    check('L backspace after one more letter deletes that', (en.fresh().keys('dont x'), en.backspace() === "don't "), en.im.text);
    en.fresh('').keys('becase');
    en.keyboard.buttons[1].callback();
    check('L the word as typed can be picked', en.im.text === 'becase ', en.im.text);
    check('L and is left alone then', en.fresh('', true).keys('becase ') === 'becase ', en.im.text);
    check('L a slip that was typed over is corrected', (en.fresh().keys('tehr'), en.backspace(), en.keys('m'), en.backspace(),
        en.fresh('a ').keys('thigx'), en.backspace(), en.keys('n ') === 'a thing '), en.im.text);

    check('L a word typed twice as it is becomes this user\'s own', (en.fresh().keys('quxxly quxxly '), en.part._words.learnt.keeps('quxxly')));

    for (const [s, typed] of [
        [de, 'haus '], [de, 'nö '], [de, 'schon '], [de, 'any '], [de, 'many '], [de, 'its '], [de, 'fur '], [de, 'meeting '], [de, 'das Nihctl '],
        [en, 'aus '], [en, 'wie '], [en, 'nicht '], [en, 'monday '], [en, 'a@becasue '], [en, '/becasue '], [en, 'see Becasue '],
        [en, 'beCasue '], [en, 'ab '],
    ])
        check(`M ${typed}stays`, s.fresh().keys(typed) === typed, s.im.text);
    check('M a word that was there before', en.fresh('becasue').keys(' ') === 'becasue ', en.im.text);
    check('M a word begun before', en.fresh('beca').keys('sue ') === 'becasue ', en.im.text);
    check('M a word after the cursor went elsewhere', (en.fresh().keys('becasue'), en.part.interrupted(), en.keys(' ') === 'becasue '), en.im.text);
    en.fresh('a ').late = true;
    en.im.calls.length = 0;
    en.keys('becasue ');
    en.late = false;
    check('M a field that lags behind', !en.im.calls.some(c => c[0] === 'delete'), JSON.stringify(en.im.calls.slice(-2)));
    for (const purpose of ['PASSWORD', 'NUMBER', 'PHONE', 'URL', 'EMAIL', 'TERMINAL']) {
        en.im.content_purpose = PURPOSES[purpose];
        check(`M a field for ${purpose}`, en.fresh().keys('becasue x  ') === 'becasue x  ', en.im.text);
    }
    en.im.content_purpose = PURPOSES.NORMAL;
    en.im.content_hints = HINTS.HIDDEN_TEXT;
    check('M hidden text', en.fresh().keys('becasue x  ') === 'becasue x  ', en.im.text);
    en.im.content_hints = 0;
    for (const key of ['autocorrect', 'word-suggestions']) {
        en.settings.on[key] = false;
        check(`M with ${key} off`, en.fresh().keys('becasue ') === 'becasue ', en.im.text);
        en.settings.on[key] = true;
    }
    check('M on again', en.fresh().keys('becasue ') === 'because ', en.im.text);

    // every word of a list, in lower case, as listed and at a sentence's start
    for (const [s, locale] of [[de, 'de'], [en, 'en_US']]) {
        const {lexicon} = s.part._words;
        const changed = lexicon.words.filter(w => [w, w.toLowerCase(), w.charAt(0).toUpperCase() + w.slice(1)]
            .some(v => suggest.autocorrection(lexicon, null, v, null, true) !== null));
        check(`M none of the ${lexicon.words.length} words of ${locale} changes`, changed.length === 0, changed.slice(0, 5).join(' '));
    }

    check('N two spaces', en.fresh().keys('done  ') === 'done. ', en.im.text);
    check('N backspace takes it back', en.backspace() === 'done  ', en.im.text);
    check('N a third space', en.fresh().keys('done   ') === 'done.  ', en.im.text);
    check('N after a bracket and a number', en.fresh().keys('(12)  ') === '(12). ', en.im.text);
    check('N after a correction', en.fresh().keys('see thier  ') === 'see their. ', en.im.text);
    for (const text of ['  ', 'done.  ', 'done -  '])
        check(`N not after "${text}"`, en.fresh().keys(text) === text, en.im.text);
    en.fresh().keys('done ');
    check('N not when slow', en.keys(' ', 2000) === 'done  ', en.im.text);
    en.settings.on['autocorrect'] = false;
    check('N without the corrections', en.fresh().keys('done  ') === 'done. ', en.im.text);
    en.settings.on['double-space-period'] = false;
    check('N with its key off', en.fresh().keys('done  ') === 'done  ', en.im.text);
    de.part.destroy();
    en.part.destroy();
}

GLib.spawn_command_line_sync(`rm -rf ${dataDir}`);
console.log(failures === 0 ? 'TEST ALL PASSED' : `TEST ${failures} FAILED`);
imports.system.exit(failures === 0 ? 0 : 1);
