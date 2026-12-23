// Connects the game to the page: the frame loop, the canvas size, score and lives.
import { createGame } from './game.js';
import { listen } from './input.js';
import { drawPlain } from './draw.js';

const MESSAGES = {
  ready: 'Tap to launch',
  playing: '',
  cleared: 'Level cleared!\nTap to play again',
  gameover: 'Game over\nTap to play again',
};

// draw(context, game, seconds) draws one frame, in field units.
// onEvent(event, game) runs for each thing that happens, just before that
// frame is drawn, so a break effect and its sound start together.
export function startGame({ level, settings, draw = drawPlain, onEvent = () => {} }) {
  const stage = document.querySelector('#stage');
  const canvas = stage.querySelector('canvas');
  const context = canvas.getContext('2d');
  const scoreText = document.querySelector('#score');
  const livesText = document.querySelector('#lives');
  const messageText = document.querySelector('#message');

  const game = createGame(level, settings);
  const moveWithKeys = listen(game, stage);

  function fitCanvas() {
    const width = Math.round(stage.getBoundingClientRect().width * Math.min(devicePixelRatio, 3));
    const height = Math.round((width * settings.field.height) / settings.field.width);
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
  }

  function show(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  let lastTime = null;
  function frame(time) {
    const seconds = lastTime === null ? 0 : Math.max(0, (time - lastTime) / 1000);
    lastTime = time;
    moveWithKeys(Math.min(seconds, 0.1));
    for (const event of game.advance(seconds)) onEvent(event, game);

    fitCanvas();
    const scale = canvas.width / settings.field.width;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    draw(context, game, seconds);
    show(scoreText, `Score ${game.score}`);
    show(livesText, `Lives ${game.lives}`);
    show(messageText, MESSAGES[game.status]);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return game;
}
