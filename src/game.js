// The rules: lives, score, speed and what happens when. No drawing or input.
import { aim, buildBricks, setSpeed, stepBall } from './physics.js';

export const STEP = 1 / 240; // seconds of play per physics step
const LONGEST_FRAME = 0.1; // a stalled page slows down instead of jumping ahead

// status is 'ready' (ball on the paddle), 'playing', 'cleared' or 'gameover'.
export function createGame(level, settings) {
  const { field, paddle: paddleSize, ball: ballSettings } = settings;
  const minX = paddleSize.width / 2;
  const maxX = field.width - minX;

  let events = [];
  let leftover = 0; // time not yet turned into steps
  let paddleBefore; // where the paddle was at the last step
  let ballBefore; // where the ball was one step ago
  let brickTotal;

  const game = {
    settings,
    status: 'ready',
    score: 0,
    lives: 0,
    streak: 0, // bricks broken since the ball last touched the paddle
    bricks: [],
    paddle: { x: field.width / 2, y: paddleSize.y, width: paddleSize.width, height: paddleSize.height },
    ball: { x: 0, y: 0, vx: 0, vy: 0, radius: ballSettings.radius },

    // Ball speed for how much of the level is gone.
    get speed() {
      const progress = brickTotal > 1 ? (brickTotal - game.bricks.length) / (brickTotal - 1) : 0;
      return ballSettings.startSpeed + (ballSettings.maxSpeed - ballSettings.startSpeed) * Math.min(1, progress);
    },

    restart() {
      game.score = 0;
      game.lives = settings.lives;
      game.bricks = buildBricks(level, settings);
      brickTotal = game.bricks.length;
      waitOnPaddle();
    },

    // The one action button: launches a waiting ball, or starts over at the end.
    press() {
      if (game.status === 'ready') {
        game.status = 'playing';
        leftover = 0;
        const side = game.paddle.x > field.width / 2 ? -1 : 1;
        aim(game.ball, side * ballSettings.launchAngle, game.speed);
        events.push({ type: 'launch' });
      } else if (game.status !== 'playing') {
        game.restart();
      }
    },

    // The paddle's x is its middle.
    movePaddleTo(x) {
      game.paddle.x = Math.max(minX, Math.min(maxX, x));
      if (game.status === 'ready') putBallOnPaddle();
    },

    movePaddleBy(distance) {
      game.movePaddleTo(game.paddle.x + distance);
    },

    // Plays forward and returns everything that happened since the last call.
    advance(seconds) {
      if (game.status === 'playing') {
        leftover += Math.min(seconds, LONGEST_FRAME);
        const steps = Math.floor(leftover / STEP);
        leftover -= steps * STEP;
        const from = paddleBefore;
        // Slide the paddle across the steps, so a fast swipe can't skip over the ball.
        for (let i = 1; i <= steps && game.status === 'playing'; i++) {
          paddleBefore = from + (game.paddle.x - from) * (i / steps);
          step();
        }
      }
      const happened = events;
      events = [];
      return happened;
    },

    // Where to draw the ball: between its last two steps, so motion looks smooth.
    drawnBall() {
      const { ball } = game;
      const part = game.status === 'playing' ? leftover / STEP : 1;
      return {
        x: ballBefore.x + (ball.x - ballBefore.x) * part,
        y: ballBefore.y + (ball.y - ballBefore.y) * part,
        radius: ball.radius,
      };
    },
  };

  function putBallOnPaddle() {
    game.ball.x = game.paddle.x;
    game.ball.y = game.paddle.y - game.ball.radius;
    ballBefore = { x: game.ball.x, y: game.ball.y };
    paddleBefore = game.paddle.x;
  }

  function waitOnPaddle() {
    game.status = 'ready';
    game.streak = 0;
    putBallOnPaddle();
  }

  function step() {
    const { ball } = game;
    ballBefore = { x: ball.x, y: ball.y };
    const hit = stepBall(ball, STEP, paddleBefore, game.bricks, settings);
    const at = { x: ball.x, y: ball.y };

    if (hit.wall) events.push({ type: 'wall', ...at });
    if (hit.paddle) {
      game.streak = 0;
      events.push({ type: 'paddle', ...at });
    }
    if (hit.brick) {
      game.bricks.splice(game.bricks.indexOf(hit.brick), 1);
      game.score += settings.points;
      game.streak += 1;
      setSpeed(ball, game.speed);
      events.push({ type: 'brick', brick: hit.brick, streak: game.streak, ...at });
      if (game.bricks.length === 0) {
        game.status = 'cleared';
        events.push({ type: 'cleared' });
      }
    }
    if (hit.lost) {
      game.lives -= 1;
      events.push({ type: 'lost', lives: game.lives, ...at });
      if (game.lives > 0) {
        waitOnPaddle();
      } else {
        game.status = 'gameover';
        events.push({ type: 'gameover' });
      }
    }
  }

  game.restart();
  return game;
}
