// Stands in for audio/audio.js in the browser tests: silent, and a record of
// every call in window.calls.
const calls = (window.calls ??= { frame: 0, log: [] });
const record = (name, details) => calls.log.push({ name, frame: calls.frame, ...details });

export const createSound = () => ({
  unlock() {
    record('unlock');
    return Promise.reject(new Error('a browser may refuse')); // must not reach the player
  },
  onEvent: (event) => record('sound', { event: { ...event } }),
  setMuted: (value) => record('setMuted', { value }),
  setVolume: (value) => record('setVolume', { value }),
  stop: () => record('stop'),
});
