// Tiny original WebAudio synth: soft bell / thud / chime cues, no audio files.
let ctx = null;
export function beep(kind) {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = { card: [660, 0.07, 'triangle'], hit: [180, 0.12, 'sawtooth'], block: [320, 0.09, 'square'],
                    gold: [1180, 0.14, 'sine'], win: [784, 0.35, 'triangle'], hurt: [130, 0.16, 'sawtooth'],
                    potion: [880, 0.18, 'sine'], click: [520, 0.05, 'sine'] }[kind] || [520, 0.05, 'sine'];
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = notes[2]; o.frequency.value = notes[0];
    g.gain.setValueAtTime(0.08, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + notes[1]);
    o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + notes[1]);
    if (kind === 'win') setTimeout(() => beep('gold'), 160);
  } catch { /* sound is optional */ }
}
