// The game's sound, "Arcade Pulse": buzzy, short retro blips. Effects only, all made in code.
// Use: const sound = createSound(); call sound.unlock() from a tap or key press;
// call sound.onEvent(event, game) for each game event.
// Six sounds: paddle, wall, brick, lost ball, level cleared and game over.

const MAX_VOICES = 3;   // oldest sound is faded out past this
const PEAK = 0.38;      // envelope level; the measured peak of one sound is lower
const WALL_PEAK = 0.15; // the wall plays often, so it is the quietest
const FADE = 0.006;     // seconds to fade out a replaced sound
const STUCK_MS = 1000;  // audio still not working this long after a tap is rebuilt

const BASE = 440;       // A4
// Semitones for each brick in a row. The first steps are wide (a chord), because
// most runs are only two or three bricks long; then it follows the major scale.
const LADDER = [0, 4, 7, 9, 11, 12, 14, 16, 17, 19];
const TAIL_STEP = 0.15; // semitones per brick past the ladder: still rising, not shrill
const HIGHEST_STREAK = 38; // the pitch holds from here
const BUZZ = [[1, 0.6], [3, 0.22], [5, 0.11], [7, 0.07]];  // [harmonic, share]; shares add to 1
const LOW = [[1, 0.4], [3, 0.35], [5, 0.25]]; // for low notes, so small speakers carry them

export function brickFrequency(streak) {
  const n = Math.min(HIGHEST_STREAK, Math.max(1, Math.floor(streak) || 1));
  const semitones = n <= LADDER.length
    ? LADDER[n - 1]
    : LADDER[LADDER.length - 1] + (n - LADDER.length) * TAIL_STEP;
  return BASE * 2 ** (semitones / 12);
}

function brick(event) {
  const hz = brickFrequency(event.streak);
  return { length: 0.09, partials: BUZZ, pitch: [[0, hz], [0.03, hz * 1.5]] };
}

// One entry for each event that makes a sound. pitch is [seconds from start, Hz].
const SOUNDS = {
  paddle: () => ({ length: 0.07, partials: LOW, pitch: [[0, 330], [0.025, 440]] }),
  wall: () => ({ length: 0.045, peak: WALL_PEAK, partials: LOW, pitch: [[0, 220]] }),
  brick,
  // The first hit on a two-hit brick: the brick sound at the current pitch.
  crack: brick,
  // The last life plays only the game over sound.
  lost: (event) => (event.lives === 0 ? null : {
    length: 0.54,
    partials: LOW,
    pitch: [[0, 587.33], [0.09, 493.88], [0.18, 415.3], [0.27, 349.23], [0.36, 293.66]],
  }),
  // A quick climb, then a flourish on the top notes.
  cleared: () => ({
    length: 0.72,
    partials: BUZZ,
    pitch: [[0, 440], [0.08, 554.37], [0.16, 659.25], [0.24, 880], [0.36, 659.25], [0.42, 880]],
  }),
  // Four slow falling notes, lower and longer than a lost ball.
  gameover: () => ({
    length: 1.2,
    partials: LOW,
    pitch: [[0, 440], [0.18, 329.63], [0.36, 261.63], [0.54, 220]],
  }),
};

export function createSound() {
  let ctx = null;
  let master = null;
  let voices = [];
  let volume = 1;
  let muted = false;
  let askedAt = null; // when we first asked stopped audio to start
  let seen = null;    // the audio clock at an earlier unlock, to spot a frozen one

  // A short ramp while something is playing, so mute and volume don't click.
  function applyLevel() {
    if (!master) return;
    const now = ctx.currentTime;
    const level = muted ? 0 : volume;
    const playing = voices.some((v) => v.end > now && v.start < now);
    master.gain.cancelScheduledValues(now);
    if (!playing) {
      master.gain.setValueAtTime(level, now);
      return;
    }
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(level, now + 0.008);
  }

  function build(AudioContext) {
    ctx = new AudioContext();
    voices = [];
    askedAt = null;
    seen = null;
    ctx.onstatechange = () => {
      seen = null;
      if (ctx.state === 'running') askedAt = null;
    };
    master = ctx.createGain();
    // Safety limiter: untouched up to 0.8, never above 0.98, however sounds pile up.
    const limiter = ctx.createWaveShaper();
    limiter.curve = Float32Array.from({ length: 2001 }, (_, i) => {
      const x = i / 1000 - 1;
      const over = Math.abs(x) - 0.8;
      return over <= 0 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh(over / 0.18));
    });
    master.connect(limiter);
    limiter.connect(ctx.destination);
    applyLevel();
  }

  // Phones can leave audio that never restarts, or that says it is running
  // while its clock stands still. Only a new one gets sound back then.
  function stuck() {
    const now = performance.now();
    if (ctx.state === 'closed') return true;
    if (ctx.state !== 'running') {
      if (askedAt === null) askedAt = now;
      return now - askedAt > STUCK_MS;
    }
    askedAt = null;
    if (seen && seen.clock === ctx.currentTime) return now - seen.at > STUCK_MS;
    seen = { clock: ctx.currentTime, at: now };
    return false;
  }

  // Safe to call on every tap and key press. Never rejects.
  function unlock() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return Promise.resolve();
    try {
      if (!ctx) {
        build(AudioContext);
      } else if (stuck()) {
        const old = ctx;
        old.onstatechange = null;
        if (old.state !== 'closed') old.close().catch(() => {});
        build(AudioContext);
      }
      if (ctx.state === 'running') return Promise.resolve();
      stop(); // so the rest of a cut-off sound doesn't play late
      if (askedAt === null) askedAt = performance.now();
      return ctx.resume().catch(() => {}); // the next tap tries again
    } catch {
      return Promise.resolve(); // the game carries on without sound
    }
  }

  function drop(voice, now) {
    const fade = voice.start >= now ? 0 : FADE; // not heard yet: silence at once
    voice.cut.gain.setValueAtTime(fade ? 1 : 0, now);
    if (fade) voice.cut.gain.linearRampToValueAtTime(0, now + fade);
    voice.oscillators.forEach((o) => o.stop(now + fade));
  }

  function stop() {
    if (!ctx) return;
    voices.forEach((v) => drop(v, ctx.currentTime));
    voices = [];
  }

  function play({ length, peak = PEAK, partials, pitch }) {
    const now = ctx.currentTime;
    voices = voices.filter((v) => v.end > now);
    while (voices.length >= MAX_VOICES) drop(voices.shift(), now);

    const envelope = ctx.createGain();
    const cut = ctx.createGain();
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(peak, now + 0.005);
    envelope.gain.setValueAtTime(peak, now + length * 0.6);
    envelope.gain.linearRampToValueAtTime(0, now + length);
    envelope.connect(cut);
    cut.connect(master);

    const oscillators = partials.map(([harmonic, share]) => {
      const osc = ctx.createOscillator();
      const level = ctx.createGain();
      level.gain.value = share;
      pitch.forEach(([at, hz]) => osc.frequency.setValueAtTime(hz * harmonic, now + at));
      osc.connect(level);
      level.connect(envelope);
      osc.start(now);
      osc.stop(now + length);
      return osc;
    });
    oscillators[0].onended = () => cut.disconnect();
    voices.push({ start: now, end: now + length, cut, oscillators });
  }

  return {
    name: 'Arcade Pulse',
    unlock,
    onEvent(event) {
      const data = typeof event === 'string' ? { type: event } : event;
      if (!data || !ctx || ctx.state !== 'running' || muted || !Object.hasOwn(SOUNDS, data.type)) return;
      const spec = SOUNDS[data.type](data);
      if (spec) play(spec);
    },
    setMuted(value) {
      muted = Boolean(value);
      applyLevel();
      if (muted && ctx) { // so nothing comes back on unmute
        const now = ctx.currentTime;
        voices.forEach((v) => drop(v, now));
        voices = [];
      }
    },
    setVolume(value) { volume = Math.min(1, Math.max(0, Number(value) || 0)); applyLevel(); },
    stop,
  };
}
