// The shell's Gvc.MixerControl, not before the quick settings have their volume slider.
//
// The first who asks for the mixer opens it, and it then tells of each output once ("output-added"). The slider's list of
// outputs is made of nothing else. The quick settings make the slider late, after they imported other modules, and the
// extension starts before that. Asked for at once, the mixer now and then told of the outputs before the slider listened:
// its list stayed empty until the shell's next start, with no way to choose another output.
import Gvc from 'gi://Gvc';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

// calls USE with the mixer once, now or when the slider is there; returns what takes the wish back
export function withMixer(use) {
    const {quickSettings} = Main.panel.statusArea;
    const indicators = quickSettings?._indicators;
    if (!indicators || quickSettings._volumeOutput) {
        use(getMixerControl());
        return () => {};
    }
    // the slider is made before the first of the indicators is put in
    let id = indicators.connect('child-added', () => {
        if (!quickSettings._volumeOutput)
            return;
        cancel();
        use(getMixerControl());
    });
    const cancel = () => {
        if (id)
            indicators.disconnect(id);
        id = 0;
    };
    return cancel;
}

// Whether an output of MIXER's runs: something plays there, silence too. PipeWire suspends an output five seconds after
// the last stream stopped. True as well while the mixer does not know
export function soundRuns(mixer) {
    return mixer?.get_state() !== Gvc.MixerControlState.READY ||
        mixer.get_sinks().some(sink => sink.get_state() === Gvc.MixerStreamState.RUNNING);
}
