// Runs the game on the page: the frame loop, moving between screens, pausing
// and saving.
import { createGame } from './game.js';
import { listen } from './input.js';
import { addOptions } from './options.js';
import { loadSave, store } from './save.js';
import { createScreens } from './screens.js';

// The page where players choose a game. The Games button opens it.
const GAMES_HUB = 'https://creation-studios.github.io/';

// art and sound are described in art/art.js and audio/audio.js. Each event goes
// to both just before its frame is drawn, so an effect and its sound start together.
export function startGame({ levels, settings, text, art, sound }) {
  const stage = document.querySelector('#stage');
  const canvas = stage.querySelector('canvas');
  const context = canvas.getContext('2d');
  const levelText = document.querySelector('#level');
  const scoreText = document.querySelector('#score');
  const livesText = document.querySelector('#lives');
  const messageText = document.querySelector('#message');
  const pauseButton = document.querySelector('#pause');
  pauseButton.textContent = text.pause;
  const gamesButton = document.querySelector('#games');
  gamesButton.textContent = text.games.label;
  gamesButton.setAttribute('aria-label', text.games.spoken);

  const save = loadSave(levels, settings);
  const game = createGame(levels, settings);
  const input = listen(game, stage);
  const screens = createScreens(save, text, { begin, resume });
  addOptions(save, { art, sound, text: text.options });

  function openScreen(id) {
    input.letGo();
    pauseButton.disabled = true;
    screens.show(id, game);
  }

  function closeScreen() {
    pauseButton.disabled = false;
    screens.close();
  }

  // Starts the level in `run`, or a new game.
  function begin(run = null) {
    save.run = run;
    store(save);
    art.reset();
    game.start(run ?? {});
    closeScreen();
  }

  function pause() {
    if (!game.active) return;
    game.pause();
    sound.stop();
    openScreen('paused');
  }

  function resume() {
    game.resume();
    closeScreen();
  }

  pauseButton.addEventListener('click', pause);
  addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code !== 'KeyP' && event.code !== 'Escape') return;
    if (!document.querySelector('#paused').hidden) resume();
    else pause();
  });
  // Nothing un-pauses the game when the player comes back.
  function leave() {
    sound.stop(); // on every screen: a level's end has a sound of its own
    pause();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
  addEventListener('pagehide', leave);
  gamesButton.addEventListener('click', () => {
    leave(); // the hub may load slowly, and the ball mustn't move meanwhile
    // Pausing focuses Resume, where an Enter key still held down would press it.
    gamesButton.focus({ preventScroll: true });
    location.assign(GAMES_HUB);
  });
  // Browsers press a button when Space is released, by when an end screen may
  // have taken the focus. This leaves as soon as Space goes down, as Enter does.
  gamesButton.addEventListener('keydown', (event) => {
    if (event.code !== 'Space') return;
    event.preventDefault();
    if (!event.repeat) gamesButton.click();
  });
  gamesButton.addEventListener('keyup', (event) => {
    if (event.code === 'Space') event.preventDefault(); // or some browsers press it again
  });
  // Browser Back can show the page just as it was left, with focus still on
  // Games. Enter should press the open screen's main button, not leave again.
  addEventListener('pageshow', (event) => {
    if (!event.persisted || document.activeElement !== gamesButton) return;
    document.querySelector('.screen:not([hidden]) button:not([hidden])')?.focus({ preventScroll: true });
  });

  // Browsers differ in which part of a tap lets sound start, so all of them try,
  // every time, because a phone may stop the sound while it's locked.
  const unlock = () => Promise.resolve(sound.unlock()).catch(() => {});
  for (const type of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, unlock);

  function handle(event) {
    art.onEvent(event, game);
    sound.onEvent(event, game);
    if (game.score > save.best) {
      save.best = game.score;
      store(save);
    }
    if (event.type === 'cleared' || event.type === 'gameover') {
      const { status, level, score, lives } = game;
      save.run = status === 'cleared' ? { level: level + 1, score, lives } : null;
      store(save);
    }
  }

  // Returns whether the canvas changed size, which also wipes it.
  function fitCanvas() {
    const width = Math.round(stage.getBoundingClientRect().width * Math.min(devicePixelRatio, 3));
    const height = Math.round((width * settings.field.height) / settings.field.width);
    if (canvas.width === width && canvas.height === height) return false;
    canvas.width = width;
    canvas.height = height;
    return true;
  }

  function write(element, words) {
    if (element.textContent !== words) element.textContent = words;
  }

  let lastTime = null;
  let sinceEnd = 0; // seconds since the level or the game ended
  function frame(time) {
    const seconds = lastTime === null ? 0 : Math.max(0, (time - lastTime) / 1000);
    lastTime = time;
    input.moveWithKeys(Math.min(seconds, 0.1));
    for (const event of game.advance(seconds)) handle(event);

    // While paused the last picture stays up, so effects freeze too.
    const resized = fitCanvas();
    if (!game.paused || resized) {
      const scale = canvas.width / settings.field.width;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      art.draw(context, game, game.paused ? 0 : seconds);
    }
    write(levelText, text.level(game.level + 1));
    write(scoreText, text.score(game.score));
    write(livesText, text.lives(game.lives));
    write(messageText, game.active && game.status === 'ready' ? text.launch[screens.device] : '');

    const ended = !game.paused && !game.active;
    if (ended && !screens.open) {
      pauseButton.disabled = true;
      sinceEnd += seconds;
      if (sinceEnd >= settings.endDelay) openScreen(game.status);
    } else {
      sinceEnd = 0;
    }
    requestAnimationFrame(frame);
  }

  game.pause(); // until the player presses Start
  openScreen('start');
  requestAnimationFrame(frame);
  return game;
}
