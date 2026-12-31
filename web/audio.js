// BLOODTIDE sound engine.
// All audio is synthesized live with WebAudio: no sample files, no downloads.
// Blood sends a bitmask of sound events from step(); this module gives them a voice.

export const EV = {
  SHOOT: 1,
  HIT: 2,
  KILL: 4,
  HURT: 8,
  DASH: 16,
  ORB: 32,
  HEART: 64,
  BOON_OPEN: 128,
  BOON_PICK: 256,
  WAVE: 512,
  BOSS: 1024,
  BOSS_DIE: 2048,
  VICTORY: 4096,
  DEFEAT: 8192,
  FRENZY: 16384,
  PAUSE: 32768,
  RESUME: 65536,
  MOVE: 131072,
  START: 262144,
  BOSS_HURT: 524288,
  CLEAR: 1048576,
};

const MASTER_VOLUME = 0.62;
const STEP_DUR = 0.16; // 16th note at 93.75 BPM

// Four bars in D minor: Dm, Bb, Gm, A.
const CHORDS = [
  { root: 73.42, pad: [146.83, 174.61, 220.0], arp: [293.66, 349.23, 440.0, 523.25, 587.33, 698.46] },
  { root: 58.27, pad: [116.54, 146.83, 174.61], arp: [233.08, 293.66, 349.23, 440.0, 466.16, 587.33] },
  { root: 49.0, pad: [98.0, 116.54, 146.83], arp: [196.0, 233.08, 293.66, 392.0, 466.16, 587.33] },
  { root: 55.0, pad: [110.0, 130.81, 164.81], arp: [220.0, 261.63, 329.63, 440.0, 523.25, 659.25] },
];

export function createAudio() {
  let ctx = null;
  let master = null;
  let sfxBus = null;
  let musicBus = null;
  let noiseBuf = null;
  let timer = null;

  let muted = false;
  let scene = 'title';
  let tide = 0;

  let nextStepTime = 0;
  let stepIndex = 0;

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER_VOLUME;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 18;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    master.connect(comp);
    comp.connect(ctx.destination);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.95;
    sfxBus.connect(master);

    musicBus = ctx.createGain();
    musicBus.gain.value = 0.56;
    musicBus.connect(master);

    const len = Math.floor(ctx.sampleRate * 0.7);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    nextStepTime = ctx.currentTime + 0.1;
    stepIndex = 0;
    timer = setInterval(schedule, 45);
    return true;
  }

  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function setMuted(m) {
    muted = !!m;
    if (master && ctx) {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, ctx.currentTime, 0.03);
    }
  }

  function setScene(nextScene, nextTide) {
    scene = nextScene;
    tide = nextTide || 0;
  }

  // ------------------------------------------------------------ synth voices

  function tone(o) {
    if (!ctx) return;
    const t0 = ctx.currentTime + (o.when || 0);
    const dur = o.dur || 0.1;
    const vol = o.vol ?? 0.1;
    const attack = Math.min(o.attack ?? 0.006, dur * 0.5);
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(1, o.f0), t0);
    if (o.f1 && o.f1 !== o.f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t0 + dur);
    }
    if (o.detune) osc.detune.setValueAtTime(o.detune, t0);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(o.lp, t0);
      if (o.lp1) f.frequency.exponentialRampToValueAtTime(o.lp1, t0 + dur);
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(o.bus || sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.04);
  }

  function noise(o) {
    if (!ctx || !noiseBuf) return;
    const t0 = ctx.currentTime + (o.when || 0);
    const dur = o.dur || 0.1;
    const vol = o.vol ?? 0.1;
    const attack = Math.min(o.attack ?? 0.004, dur * 0.5);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(Math.max(20, o.f0 || 1000), t0);
    if (o.f1 && o.f1 !== o.f0) {
      f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + dur);
    }
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(o.bus || sfxBus);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  function arp(freqs, spacing, dur, vol, type, when) {
    freqs.forEach((f, i) => {
      tone({ type: type || 'triangle', f0: f, dur, vol, when: (when || 0) + i * spacing, attack: 0.01, lp: type === 'triangle' ? 3200 : undefined });
    });
  }

  // ------------------------------------------------------------ event sounds

  function playEvents(ev) {
    if (!ctx || muted) return;
    const E = EV;

    if (ev & E.SHOOT) {
      const j = 0.94 + Math.random() * 0.12;
      tone({ type: 'triangle', f0: 780 * j, f1: 350 * j, dur: 0.075, vol: 0.05, lp: 2600 });
      noise({ dur: 0.035, vol: 0.016, type: 'highpass', f0: 2600 });
    }
    if (ev & E.HIT) {
      noise({ dur: 0.06, vol: 0.085, type: 'bandpass', f0: 950, f1: 320, q: 0.9 });
      tone({ type: 'square', f0: 190, f1: 110, dur: 0.055, vol: 0.036, lp: 760 });
    }
    if (ev & E.KILL) {
      noise({ dur: 0.15, vol: 0.1, type: 'lowpass', f0: 1300, f1: 180 });
      tone({ type: 'sine', f0: 185, f1: 68, dur: 0.17, vol: 0.115 });
    }
    if (ev & E.DASH) {
      noise({ dur: 0.24, vol: 0.13, type: 'bandpass', f0: 460, f1: 2400, q: 1.1, attack: 0.03 });
      tone({ type: 'sine', f0: 280, f1: 880, dur: 0.18, vol: 0.05 });
    }
    if (ev & E.HURT) {
      tone({ type: 'sawtooth', f0: 170, f1: 46, dur: 0.4, vol: 0.22, lp: 900 });
      noise({ dur: 0.26, vol: 0.16, type: 'lowpass', f0: 1500, f1: 200 });
    }
    if (ev & E.ORB) {
      tone({ type: 'sine', f0: 1280 + Math.random() * 180, f1: 1700, dur: 0.065, vol: 0.035 });
    }
    if (ev & E.HEART) {
      tone({ type: 'sine', f0: 659.25, dur: 0.13, vol: 0.115 });
      tone({ type: 'sine', f0: 987.77, when: 0.095, dur: 0.24, vol: 0.11 });
      tone({ type: 'triangle', f0: 1318.5, when: 0.095, dur: 0.24, vol: 0.04, lp: 3600 });
    }
    if (ev & E.BOON_OPEN) {
      arp([392.0, 493.88, 587.33, 783.99], 0.075, 0.65, 0.062, 'sine', 0);
      noise({ dur: 0.5, vol: 0.025, type: 'highpass', f0: 4200, f1: 6500, attack: 0.15 });
    }
    if (ev & E.BOON_PICK) {
      arp([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.07, 0.55, 0.09, 'triangle', 0);
      tone({ type: 'sine', f0: 130.81, dur: 0.5, vol: 0.09, attack: 0.02 });
      noise({ dur: 0.35, vol: 0.03, type: 'highpass', f0: 5200, f1: 7600, attack: 0.08 });
    }
    if (ev & E.WAVE) {
      tone({ type: 'sawtooth', f0: 98.0, f1: 92.0, dur: 0.62, vol: 0.09, lp: 480, attack: 0.08 });
      tone({ type: 'sawtooth', f0: 146.83, dur: 0.55, vol: 0.055, lp: 560, attack: 0.1, when: 0.08 });
      noise({ dur: 0.45, vol: 0.045, type: 'lowpass', f0: 500, f1: 1100, attack: 0.1 });
    }
    if (ev & E.CLEAR) {
      arp([783.99, 987.77, 1174.66], 0.08, 0.5, 0.055, 'sine', 0);
      noise({ dur: 0.35, vol: 0.02, type: 'highpass', f0: 5000, f1: 7000, attack: 0.08 });
    }
    if (ev & E.BOSS) {
      tone({ type: 'sawtooth', f0: 58, f1: 40, dur: 1.15, vol: 0.16, lp: 260, lp1: 150, attack: 0.06 });
      tone({ type: 'sawtooth', f0: 87, f1: 61, dur: 0.95, vol: 0.085, lp: 340, attack: 0.08, when: 0.04 });
      noise({ dur: 0.9, vol: 0.11, type: 'lowpass', f0: 620, f1: 130, attack: 0.1 });
    }
    if (ev & E.BOSS_HURT) {
      noise({ dur: 0.09, vol: 0.11, type: 'bandpass', f0: 520, f1: 220, q: 0.8 });
      tone({ type: 'sine', f0: 95, f1: 46, dur: 0.13, vol: 0.13 });
    }
    if (ev & E.FRENZY) {
      tone({ type: 'sawtooth', f0: 180, f1: 760, dur: 0.48, vol: 0.1, lp: 1500, lp1: 3600, attack: 0.03 });
      arp([880.0, 1108.73, 1318.5, 1760.0], 0.065, 0.55, 0.065, 'triangle', 0.2);
      noise({ dur: 0.55, vol: 0.06, type: 'highpass', f0: 1800, f1: 5200, attack: 0.1 });
    }
    if (ev & E.START) {
      tone({ type: 'sine', f0: 392.0, dur: 0.2, vol: 0.09 });
      tone({ type: 'sine', f0: 587.33, when: 0.09, dur: 0.32, vol: 0.09 });
      noise({ dur: 0.3, vol: 0.02, type: 'highpass', f0: 5200, attack: 0.05 });
    }
    if (ev & E.PAUSE) {
      tone({ type: 'triangle', f0: 440, f1: 330, dur: 0.14, vol: 0.07 });
      tone({ type: 'sine', f0: 220, f1: 165, dur: 0.16, vol: 0.05, when: 0.03 });
    }
    if (ev & E.RESUME) {
      tone({ type: 'triangle', f0: 330, f1: 440, dur: 0.14, vol: 0.07 });
      tone({ type: 'sine', f0: 165, f1: 220, dur: 0.16, vol: 0.05, when: 0.03 });
    }
    if (ev & E.MOVE) {
      tone({ type: 'triangle', f0: 640, dur: 0.055, vol: 0.035 });
    }
    if (ev & E.BOSS_DIE) {
      noise({ dur: 1.05, vol: 0.28, type: 'lowpass', f0: 2600, f1: 70, attack: 0.005 });
      tone({ type: 'sine', f0: 140, f1: 32, dur: 1.1, vol: 0.28 });
      tone({ type: 'sawtooth', f0: 220, f1: 55, dur: 0.7, vol: 0.09, lp: 700 });
      noise({ dur: 0.9, vol: 0.07, type: 'highpass', f0: 2600, f1: 6400, when: 0.3, attack: 0.2 });
    }
    if (ev & E.VICTORY) {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568.0];
      notes.forEach((f, i) => {
        tone({ type: 'triangle', f0: f, dur: i === notes.length - 1 ? 1.1 : 0.55, vol: 0.105, when: 0.45 + i * 0.115, lp: 3600 });
        tone({ type: 'sine', f0: f / 2, dur: 0.6, vol: 0.05, when: 0.45 + i * 0.115 });
      });
      [130.81, 196.0, 261.63, 329.63].forEach((f, i) => {
        tone({ type: 'sine', f0: f, dur: 2.1, vol: 0.065, when: 1.1 + i * 0.02, attack: 0.06 });
      });
      noise({ dur: 1.5, vol: 0.035, type: 'highpass', f0: 4200, f1: 7200, when: 0.6, attack: 0.4 });
    }
    if (ev & E.DEFEAT) {
      const notes = [392.0, 349.23, 311.13, 261.63, 196.0];
      notes.forEach((f, i) => {
        tone({ type: 'sawtooth', f0: f, dur: i === notes.length - 1 ? 1.35 : 0.62, vol: 0.085, when: 0.08 + i * 0.2, lp: 900 });
        tone({ type: 'sine', f0: f / 2, dur: 0.7, vol: 0.07, when: 0.08 + i * 0.2 });
      });
      noise({ dur: 1.1, vol: 0.13, type: 'lowpass', f0: 900, f1: 90, when: 0.1, attack: 0.02 });
      tone({ type: 'sine', f0: 98, f1: 37, dur: 1.5, vol: 0.16, when: 0.1 });
    }
  }

  // ------------------------------------------------------------ adaptive music

  function musicStep(absStep, t) {
    if (!ctx) return;
    const when = Math.max(0, t - ctx.currentTime);
    const bar = Math.floor(absStep / 16) % 4;
    const s = absStep % 16;
    const chord = CHORDS[bar];
    const playing = scene === 'play';
    const boss = playing && tide >= 8;
    const calm = scene === 'title' || scene === 'boon';
    const end = scene === 'over' || scene === 'win';

    // Pad at the start of each bar.
    if (s === 0) {
      chord.pad.forEach((f, i) => {
        tone({ type: 'triangle', f0: f, dur: 2.7, vol: 0.036, when, attack: 0.7, lp: 720, bus: musicBus, detune: i === 1 ? 4 : 0 });
      });
      if (calm) {
        tone({ type: 'sine', f0: chord.pad[2] * 2, dur: 2.4, vol: 0.022, when, attack: 0.9, bus: musicBus });
      }
    }

    // Bass pulse during play.
    if (playing) {
      const bassSteps = boss ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 3, 6, 8, 11, 14];
      if (bassSteps.includes(s)) {
        const root = (boss && (s === 6 || s === 14)) ? chord.root * 2 : chord.root;
        tone({ type: 'triangle', f0: root, dur: boss ? 0.19 : 0.32, vol: boss ? 0.15 : 0.13, when, attack: 0.012, lp: boss ? 360 : 240, bus: musicBus });
      }
      // Kick.
      const kicks = boss ? [0, 4, 8, 12] : [0, 6, 8, 11];
      if (kicks.includes(s)) {
        tone({ type: 'sine', f0: 118, f1: 43, dur: 0.17, vol: 0.17, when, attack: 0.004, bus: musicBus });
      }
      // Hat.
      if ((s % 2) === 1 || boss) {
        noise({ dur: 0.035, vol: (s % 4) === 2 ? 0.034 : 0.023, type: 'highpass', f0: 7200, when, bus: musicBus });
      }
      // Soft snare on 2 and 4.
      if (s === 4 || s === 12) {
        noise({ dur: 0.11, vol: 0.055, type: 'bandpass', f0: 1700, q: 0.9, when, bus: musicBus });
      }
    }

    // Arpeggio / pluck.
    let arpSteps = [];
    let arpSeq = [];
    let arpNoteVol = 0.05;
    let arpNoteDur = 0.3;
    let arpOctave = 1;
    let arpBus = musicBus;
    if (playing) {
      arpSteps = boss ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] : [0, 2, 4, 6, 8, 10, 12, 14];
      arpSeq = boss ? [0, 2, 1, 3, 2, 4, 3, 5, 4, 2, 3, 1, 2, 0, 1, 3] : [0, 2, 1, 3, 2, 4, 3, 2];
      arpNoteVol = boss ? 0.036 : 0.045;
      arpNoteDur = boss ? 0.14 : 0.28;
      arpOctave = boss ? 2 : 1;
    } else if (scene === 'title') {
      arpSteps = [0, 4, 8, 10, 14];
      arpSeq = [1, 3, 2, 4, 5];
      arpNoteVol = 0.055;
      arpNoteDur = 0.7;
      arpOctave = 2;
    } else if (scene === 'boon') {
      arpSteps = [2, 6, 10, 14];
      arpSeq = [2, 4, 3, 5];
      arpNoteVol = 0.055;
      arpNoteDur = 0.65;
      arpOctave = 2;
    } else if (scene === 'win') {
      arpSteps = [0, 4, 8, 12];
      arpSeq = [0, 2, 4, 5];
      arpNoteVol = 0.05;
      arpNoteDur = 0.8;
      arpOctave = 2;
    } else if (scene === 'pause') {
      arpSteps = [0, 8];
      arpSeq = [2, 4];
      arpNoteVol = 0.03;
      arpNoteDur = 0.7;
      arpOctave = 1;
    } else if (end) {
      arpSteps = [0, 8];
      arpSeq = [2, 4];
      arpNoteVol = 0.032;
      arpNoteDur = 0.9;
      arpOctave = 1;
    }
    const ai = arpSteps.indexOf(s);
    if (ai >= 0) {
      const noteIdx = arpSeq[ai % arpSeq.length];
      const f = chord.arp[noteIdx] * arpOctave;
      tone({ type: 'triangle', f0: f, dur: arpNoteDur, vol: arpNoteVol, when, attack: 0.012, lp: 3200, bus: arpBus });
      if (calm || boss) {
        tone({ type: 'sine', f0: f * 2, dur: arpNoteDur * 0.7, vol: arpNoteVol * 0.35, when, attack: 0.02, bus: arpBus });
      }
    }
  }

  function schedule() {
    if (!ctx) return;
    if (ctx.state !== 'running') {
      if (nextStepTime < ctx.currentTime) nextStepTime = ctx.currentTime + 0.08;
      return;
    }
    if (nextStepTime < ctx.currentTime - 0.4) {
      // Tab was asleep; join the loop cleanly.
      nextStepTime = ctx.currentTime + 0.06;
    }
    while (nextStepTime < ctx.currentTime + 0.2) {
      musicStep(stepIndex, nextStepTime);
      stepIndex += 1;
      nextStepTime += STEP_DUR;
    }
  }

  return { unlock, setMuted, setScene, playEvents, isMuted: () => muted };
}
