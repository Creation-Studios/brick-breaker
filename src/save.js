// What the browser remembers between visits. If it blocks saving, the game
// plays on with the same values in memory.
const KEY = 'brick-breaker'; // the preview page shares this web address and has its own key

const isCount = (value) => Number.isInteger(value) && value >= 0;

// Returns the saved values, with anything missing or unusable left at its default.
export function loadSave(levels, settings) {
  const save = {
    best: 0,
    run: null, // the level to continue, as it began: { level, score, lives }
    muted: false,
    volume: 100,
    reducedMotion: null, // null follows the device
  };
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(KEY));
  } catch { /* blocked or unreadable: start fresh */ }
  if (!stored || typeof stored !== 'object') return save;

  const { best, run, muted, volume, reducedMotion } = stored;
  if (isCount(best)) save.best = best;
  if (typeof muted === 'boolean') save.muted = muted;
  if (isCount(volume) && volume <= 100) save.volume = volume;
  if (typeof reducedMotion === 'boolean') save.reducedMotion = reducedMotion;
  if (run && isCount(run.level) && run.level > 0 && run.level < levels.length
    && isCount(run.score) && isCount(run.lives) && run.lives > 0 && run.lives <= settings.lives) {
    save.run = { level: run.level, score: run.score, lives: run.lives };
  }
  return save;
}

export function store(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch { /* the game works without it */ }
}
