// Embervault sound cues: a tiny original WebAudio synth.
//
// No audio files, no network — each cue is one oscillator with an
// exponential decay envelope, tuned to feel like the vault: soft bells
// for UI, a low thud for hits, a bright chime for gold and potions.
// Sound is strictly optional decoration: every failure (no AudioContext,
// autoplay policy, a browser without WebAudio) is swallowed so the game
// can never break because of a beep.
//
// The context is created lazily on the first cue, which in practice is
// the first click/keypress — exactly when browsers allow audio to start.

let audioCtx = null;

// kind -> [frequency Hz, duration s, oscillator type]
const CUES = {
  card:   [660, 0.07, 'triangle'], // card played: soft paper-and-flame flick
  hit:    [180, 0.12, 'sawtooth'], // enemy struck: low thud
  block:  [320, 0.09, 'square'],   // Block gained: muted clank
  gold:   [1180, 0.14, 'sine'],    // gold / reward / purchase chime
  win:    [784, 0.35, 'triangle'], // victory bell (followed by a chime)
  hurt:   [130, 0.16, 'sawtooth'], // player hurt: duller, lower thud
  potion: [880, 0.18, 'sine'],     // flask drunk: bright glug-chime
  click:  [520, 0.05, 'sine'],     // generic UI tick
};
const FALLBACK_CUE = CUES.click;

function ensureContext() {
  if (!audioCtx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    audioCtx = new Ctor();
  }
  return audioCtx;
}

/** Play one named cue; unknown kinds fall back to the UI tick. */
export function beep(kind) {
  try {
    const ctx = ensureContext();
    const [frequency, duration, type] = CUES[kind] || FALLBACK_CUE;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    // Short attack at modest volume, exponential decay to silence —
    // linear ramps click, exponential ones ring like a bell.
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration);
    // Victory is a two-note figure: bell, then the gold chime above it.
    if (kind === 'win') setTimeout(() => beep('gold'), 160);
  } catch {
    /* sound is optional */
  }
}
