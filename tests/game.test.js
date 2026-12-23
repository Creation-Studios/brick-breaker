// Rules and ball physics, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../data/levels.js';
import { SETTINGS } from '../data/settings.js';
import { STEP, createGame } from '../src/game.js';
import { aim, stepBall } from '../src/physics.js';

const { field, paddle, ball: ballSettings } = SETTINGS;
const RADIUS = ballSettings.radius;
const newGame = (level = LEVELS[0], settings = SETTINGS) => createGame([level], settings); // a game of one level
const types = (events) => events.map((event) => event.type);
const angle = ({ vx, vy }) => (Math.atan2(vx, -vy) * 180) / Math.PI;

function near(actual, expected, margin, message) {
  assert.ok(Math.abs(actual - expected) <= margin, `${message ?? 'value'}: ${actual} is not within ${margin} of ${expected}`);
}

// Repeatable random numbers from 0 to 1.
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Plays until `type` happens, and returns that event.
const playUntil = (game, type) => playUntilAny(game, [type]);

function playUntilAny(game, wanted) {
  for (let time = 0; time < 20; time += STEP) {
    const event = game.advance(STEP).find((one) => wanted.includes(one.type));
    if (event) return event;
  }
  assert.fail(`no ${wanted} within 20 seconds`);
}

function loseBall(game) {
  game.press();
  game.ball.x = 20;
  game.ball.y = paddle.y + 40;
  aim(game.ball, 0, 300);
  game.ball.vy = 300;
  playUntil(game, 'lost');
}

test('a new game has three lives, no score and a waiting ball', () => {
  const game = newGame();
  assert.equal(game.lives, 3);
  assert.equal(game.score, 0);
  assert.equal(game.status, 'ready');
  assert.equal(game.bricks.length, 35);
  game.advance(1);
  assert.equal(game.ball.y, paddle.y - RADIUS);
});

test('the waiting ball follows the paddle, and a press launches it upward', () => {
  const game = newGame();
  game.movePaddleTo(100);
  assert.equal(game.ball.x, 100);
  game.press();
  assert.equal(game.status, 'playing');
  assert.ok(game.ball.vy < 0);
  assert.ok(game.ball.vx > 0, 'launches toward the roomier side');
  near(Math.hypot(game.ball.vx, game.ball.vy), 300, 1e-9);
});

test('a press during play does nothing', () => {
  const game = newGame();
  game.press();
  const before = { ...game.ball };
  game.press();
  assert.deepEqual({ ...game.ball }, before);
});

test('a brick breaks in one hit, scores its points and turns the ball back', () => {
  const game = newGame();
  game.press();
  const { brick, streak } = playUntil(game, 'brick');
  assert.equal(game.bricks.length, 34);
  assert.ok(!game.bricks.includes(brick));
  assert.equal(game.score, SETTINGS.points);
  assert.equal(streak, 1);
  assert.ok(game.ball.vy > 0);
});

test('bricks in a row are counted from the last paddle touch', () => {
  const game = newGame();
  game.press();
  playUntil(game, 'brick');
  assert.equal(game.streak, 1);
  game.streak = 4;
  game.bricks.length = 0;
  game.bricks.push({ x: 0, y: 60, width: 1, height: 1, row: 0, column: 0 });
  while (game.streak) {
    game.movePaddleTo(game.ball.x);
    game.advance(STEP);
  }
  assert.ok(game.ball.vy < 0, 'reset by the paddle');
});

test('each lost ball takes one life, and the last one ends the game', () => {
  const game = newGame();
  loseBall(game);
  assert.equal(game.lives, 2);
  assert.equal(game.status, 'ready');
  loseBall(game);
  assert.equal(game.lives, 1);
  loseBall(game);
  assert.equal(game.lives, 0);
  assert.equal(game.status, 'gameover');
});

test('losing a ball keeps the broken bricks and the score', () => {
  const game = newGame();
  game.press();
  playUntil(game, 'brick');
  game.movePaddleTo(0);
  game.ball.x = 300;
  playUntil(game, 'lost');
  assert.equal(game.score, 10);
  assert.equal(game.bricks.length, 34);
});

test('playing again resets lives, score, bricks and speed', () => {
  const game = newGame();
  game.press();
  playUntil(game, 'brick');
  for (let i = 0; i < 3; i++) {
    game.status = 'ready';
    loseBall(game);
  }
  assert.equal(game.status, 'gameover');
  game.press();
  assert.equal(game.status, 'gameover', 'a press does not start a new game');
  game.start();
  assert.equal(game.status, 'ready');
  assert.equal(game.lives, 3);
  assert.equal(game.score, 0);
  assert.equal(game.bricks.length, 35);
  assert.equal(game.speed, 300);
});

// Plays a level through, a little off center so the ball doesn't repeat itself.
function clearLevel(game) {
  const events = [];
  for (let i = 0; i < 240 * 600 && game.active; i++) {
    if (game.status === 'ready') game.press();
    game.movePaddleTo(game.ball.x + 30 * Math.sin(i / 500));
    events.push(...game.advance(STEP));
  }
  return events;
}

test('breaking the last brick clears the level, and the last level wins the game', () => {
  const game = createGame([{ rows: ['1'] }, { rows: ['1'] }], SETTINGS);
  assert.deepEqual(types(clearLevel(game)).slice(-2), ['brick', 'cleared']);
  assert.equal(game.status, 'cleared');
  game.start({ level: 1, score: game.score, lives: 2 });
  assert.deepEqual([game.status, game.level, game.score, game.lives], ['ready', 1, 10, 2]);
  assert.deepEqual(types(clearLevel(game)).slice(-2), ['brick', 'cleared']);
  assert.equal(game.status, 'win');
});

test('there are three different levels, and two-hit bricks start in level 2', () => {
  assert.equal(LEVELS.length, 3);
  assert.equal(new Set(LEVELS.map(({ rows }) => rows.join('/'))).size, 3);
  assert.deepEqual(LEVELS.map(({ rows }) => rows.join('').includes('2')), [false, true, true]);
});

test('every level can be cleared, and its score matches its bricks', () => {
  LEVELS.forEach(({ rows }, level) => {
    const game = createGame(LEVELS, SETTINGS);
    game.start({ level });
    const events = clearLevel(game);
    const count = (cell) => rows.join('').split(cell).length - 1;
    assert.equal(game.status, level === 2 ? 'win' : 'cleared', `level ${level + 1}`);
    assert.equal(game.score, 10 * count('1') + 20 * count('2'));
    assert.equal(types(events).filter((type) => type === 'crack').length, count('2'));
  });
});

test('a level added to the list is played after the others', () => {
  const game = createGame([...LEVELS, { rows: ['1.1'] }], SETTINGS);
  game.start({ level: 2 });
  clearLevel(game);
  assert.equal(game.status, 'cleared');
  game.start({ level: 3 });
  assert.equal(game.bricks.length, 2);
  clearLevel(game);
  assert.equal(game.status, 'win');
});

test('a two-hit brick cracks on the first hit and breaks on the second', () => {
  const game = newGame({ rows: ['2.1'] });
  const [brick] = game.bricks;
  const hitIt = () => {
    Object.assign(game.ball, { x: brick.x + brick.width / 2, y: brick.y + 40, vx: 0, vy: -300 });
    return playUntilAny(game, ['crack', 'brick']);
  };
  game.press();
  game.streak = 3;
  assert.deepEqual([brick.tough, brick.cracked, game.bricks[1].tough], [true, false, false]);

  const first = hitIt();
  assert.deepEqual([first.type, first.brick, first.streak], ['crack', brick, 3]);
  assert.deepEqual([brick.cracked, game.bricks.length, game.score, game.streak], [true, 2, 0, 3]);
  assert.ok(game.ball.vy > 0, 'the ball turns back');

  const second = hitIt();
  assert.deepEqual([second.type, second.brick, second.streak], ['brick', brick, 4]);
  assert.deepEqual([game.bricks.length, game.score], [1, SETTINGS.toughPoints]);
});

test('pause freezes the ball and paddle, and resume carries on from there', () => {
  const game = newGame();
  game.press();
  game.advance(0.1);
  const before = JSON.stringify([game.ball, game.paddle, game.drawnBall()]);
  game.pause();
  assert.equal(game.active, false);
  game.movePaddleTo(50);
  game.press();
  assert.deepEqual(game.advance(5), []);
  assert.equal(JSON.stringify([game.ball, game.paddle, game.drawnBall()]), before);
  game.resume();
  assert.equal(JSON.stringify([game.ball, game.paddle, game.drawnBall()]), before);
  game.advance(STEP);
  assert.notEqual(JSON.stringify([game.ball, game.paddle, game.drawnBall()]), before);
});

test('a press while paused never launches the waiting ball', () => {
  const game = newGame();
  game.pause();
  game.press();
  game.resume();
  assert.equal(game.status, 'ready');
});

test('speed rises from 300 to 390 within the level and never goes past it', () => {
  const game = newGame();
  const speeds = [];
  game.press();
  let highest = 0;
  for (let i = 0; i < 240 * 600 && game.status === 'playing'; i++) {
    game.movePaddleTo(game.ball.x + 30 * Math.sin(i / 500));
    for (const event of game.advance(STEP)) {
      if (event.type === 'brick') speeds.push(Math.hypot(game.ball.vx, game.ball.vy));
    }
    highest = Math.max(highest, Math.hypot(game.ball.vx, game.ball.vy));
  }
  assert.equal(game.status, 'win');
  game.start();
  assert.equal(game.speed, 300, 'back to the start speed for the next level');
  assert.ok(speeds.every((speed, i) => i === 0 || speed >= speeds[i - 1] - 1e-9));
  assert.ok(speeds[0] > 300);
  near(speeds.at(-2), 390, 1e-6);
  assert.ok(highest <= 390 + 1e-6);
});

test('the paddle sends the ball up to 60 degrees to the side it was hit on', () => {
  const at = (offset) => {
    const ball = { x: 180 + offset, y: paddle.y - 2, vx: 40, vy: 300 };
    const hit = stepBall(ball, STEP, 180 + 40 * STEP, [], SETTINGS);
    assert.ok(hit.paddle, `touched at ${offset}`);
    near(Math.hypot(ball.vx, ball.vy), Math.hypot(40, 300), 1e-9);
    return angle(ball);
  };
  near(at(0), 0, 1e-9, 'center');
  const angles = [-41, -30, -20, -10, 0, 10, 20, 30, 41].map(at);
  assert.ok(angles.every((one, i) => i === 0 || one > angles[i - 1]), `wider toward the ends: ${angles}`);
  assert.ok(angles.every((one) => Math.abs(one) <= 60));
  assert.ok(angles.at(-1) > 55);
  near(angles[0], -angles.at(-1), 1e-9);
});

test('the paddle stops at the walls', () => {
  const game = newGame();
  game.movePaddleBy(-1000);
  assert.equal(game.paddle.x, paddle.width / 2);
  game.movePaddleBy(5);
  assert.equal(game.paddle.x, paddle.width / 2 + 5, 'turns around at once');
  game.movePaddleTo(5000);
  assert.equal(game.paddle.x, field.width - paddle.width / 2);
});

test('a fast swipe across the ball still catches it', () => {
  const game = newGame();
  game.movePaddleTo(40);
  game.press();
  Object.assign(game.ball, { x: 180, y: paddle.y - RADIUS - 1, vx: 0, vy: 300 });
  game.movePaddleTo(320); // one frame's worth of a very fast thumb
  assert.ok(types(game.advance(1 / 60)).includes('paddle'));
  assert.ok(game.ball.vy < 0);
});

test('1,000 wall-to-wall sweeps in 0.1 seconds: any touch beside the ball bounces it', () => {
  const random = randomFrom(15);
  const left = paddle.width / 2;
  const right = field.width - left;
  const reach = left + RADIUS;
  let touched = 0;
  let untouched = 0;
  for (let run = 0; run < 1000; run++) {
    const rate = [60, 120][run % 2];
    const [from, to] = random() < 0.5 ? [left, right] : [right, left];
    // Falls at up to 60 degrees, clear of the walls, and arrives during the sweep.
    const slant = ((random() * 120 - 60) * Math.PI) / 180;
    const vx = 390 * Math.sin(slant);
    const vy = 390 * Math.cos(slant);
    const wait = random() * 0.1;
    const x = 60 + random() * (field.width - 120) - (vx * wait) / 2;
    const y = paddle.y - vy * wait;
    const paddleAt = (time) => from + (to - from) * Math.min(1, time / 0.1);

    // Worked out separately from the game: does the paddle meet the falling
    // ball while the ball's middle is level with it? Both move in straight lines.
    let meets = false;
    for (let level = 0; level <= 2000; level++) {
      const ballY = paddle.y + (paddle.height * level) / 2000;
      const time = (ballY - y) / vy;
      if (Math.abs(x + vx * time - paddleAt(time)) < reach - 0.01) meets = true;
    }

    const game = newGame();
    game.movePaddleTo(from);
    game.press();
    Object.assign(game.ball, { x, y, vx, vy });
    let bounced = false;
    for (let frame = 1; frame <= rate && game.status === 'playing' && !bounced; frame++) {
      game.movePaddleTo(paddleAt(frame / rate));
      bounced = types(game.advance(1 / rate)).includes('paddle');
    }
    if (meets) {
      touched += 1;
      assert.ok(bounced && game.ball.vy < 0, `run ${run}: the paddle went through the ball at ${x}, ${y}`);
    } else {
      untouched += 1;
    }
  }
  assert.ok(touched > 300 && untouched > 50, `${touched} touched, ${untouched} not`);
});

test('the ball takes the same time to fall at any frame rate', () => {
  const fallTime = (framesPerSecond) => {
    const game = newGame({ rows: ['1'] });
    game.press();
    game.bricks.length = 0;
    game.movePaddleTo(0);
    Object.assign(game.ball, { x: 300, y: 60, vx: 0, vy: 300 });
    for (let frame = 1; ; frame++) {
      if (game.advance(1 / framesPerSecond).some((event) => event.type === 'lost')) return frame / framesPerSecond;
    }
  };
  const expected = (field.height + RADIUS - 60) / 300;
  for (const rate of [30, 60, 90, 120, 144]) near(fallTime(rate), expected, expected * 0.02, `${rate} frames`);
});

test('a long stall slows the game instead of jumping the ball ahead', () => {
  const game = newGame();
  game.press();
  const before = game.ball.y;
  game.advance(30);
  assert.ok(before - game.ball.y <= 31);
});

test('a badly written level is reported', () => {
  assert.throws(() => newGame({ rows: ['11', '1'] }), /wrong length/);
  assert.throws(() => newGame({ rows: ['1x'] }), /Unknown brick/);
});

test('10,000 launches at top speed: nothing passed through, no endless loops', () => {
  const random = randomFrom(12);
  const top = { ...SETTINGS, ball: { ...ballSettings, startSpeed: ballSettings.maxSpeed } };
  // Builds the message only on failure; this runs millions of times.
  const check = (passed, message) => { if (!passed) assert.fail(message()); };
  let bricksHit = 0;
  let paddleHits = 0;
  let lost = 0;
  let longestWait = 0;

  for (let run = 0; run < 10000; run++) {
    const game = newGame(LEVELS[run % LEVELS.length], top);
    // Half the runs start with random bricks missing, for tight tunnels and corners.
    if (random() < 0.5) {
      const keep = random();
      const kept = game.bricks.filter(() => random() < keep);
      if (kept.length) game.bricks.splice(0, game.bricks.length, ...kept);
    }
    game.movePaddleTo(random() * field.width);
    game.press();
    aim(game.ball, random() * 120 - 60, ballSettings.maxSpeed);

    let sinceProgress = 0;
    let miss = 0;
    for (let i = 0; i < 240 * 12 && game.status === 'playing'; i++) {
      // Mostly follows the ball, off center, sometimes too far off to reach it.
      if (i % 60 === 0) miss = (random() - 0.5) * 120;
      if (i % 4 === 0) game.movePaddleTo(game.ball.x + miss);
      const before = { x: game.ball.x, y: game.ball.y };
      const events = game.advance(STEP);
      const { ball } = game;
      if (game.status !== 'playing') {
        lost += events.some((event) => event.type === 'lost');
        break;
      }

      const speed = Math.hypot(ball.vx, ball.vy);
      check(Math.abs(speed - 390) < 1e-6, () => `run ${run}: speed ${speed}`);
      check(ball.x >= RADIUS && ball.x <= field.width - RADIUS && ball.y >= field.top + RADIUS, () => `run ${run}: through a wall`);
      // One step is far shorter than a brick is thick, so passing through one
      // would have to put the middle of the ball inside it.
      check(Math.hypot(ball.x - before.x, ball.y - before.y) < SETTINGS.bricks.height, () => `run ${run}: jumped`);
      for (const b of game.bricks) {
        const inside = ball.x > b.x && ball.x < b.x + b.width && ball.y > b.y && ball.y < b.y + b.height;
        check(!inside, () => `run ${run}: inside a brick`);
      }
      const overPaddle = Math.abs(ball.x - game.paddle.x) < paddle.width / 2 - 10;
      const fellThrough = overPaddle && before.y <= paddle.y && ball.y > paddle.y && ball.vy > 0;
      check(!fellThrough, () => `run ${run}: through the paddle`);

      sinceProgress += STEP;
      const names = types(events);
      const brickHit = names.includes('brick') || names.includes('crack');
      if (brickHit || names.includes('paddle')) {
        bricksHit += brickHit;
        paddleHits += names.includes('paddle');
        sinceProgress = 0;
      }
      longestWait = Math.max(longestWait, sinceProgress);
    }
    check(longestWait < 10, () => `run ${run}: ${longestWait} seconds with nothing happening`);
  }
  assert.ok(bricksHit > 10000 && paddleHits > 10000 && lost > 1000, `${bricksHit} bricks, ${paddleHits} paddle, ${lost} lost`);
  console.log(`${bricksHit} brick hits, ${paddleHits} paddle hits, ${lost} lost balls, longest wait ${longestWait.toFixed(2)}s`);
});
