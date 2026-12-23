// The game in a real browser. Uses Chromium; set BROWSER=webkit to use WebKit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serve } from './serve.js';

const playwright = createRequire(import.meta.url)('playwright');
const browserType = playwright[process.env.BROWSER || 'chromium'];

const PHONE = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };
const COMPUTER = { viewport: { width: 1920, height: 1080 } };

let browser;
let site;
before(async () => {
  site = await serve();
  browser = await browserType.launch();
});
after(async () => {
  await browser?.close();
  site?.close();
});

// Opens the game, runs the test, and fails on any page error or outside request.
function play(name, options, run) {
  test(name, async () => {
    const context = await browser.newContext(options);
    try {
      const page = await context.newPage();
      const problems = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (entry) => { if (entry.type() === 'error') problems.push(entry.text()); });
      page.on('request', (request) => {
        const url = request.url();
        if (!url.startsWith(site.url) && !url.startsWith('data:')) problems.push(`outside request: ${url}`);
      });
      await page.goto(site.url);
      await page.waitForFunction(() => document.querySelector('#score')?.textContent === 'Score 0');
      await run(page);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
}

const state = (page) => page.evaluate(() => {
  const { status, lives, score, paddle, ball, bricks } = window.brickBreaker;
  return { status, lives, score, paddleX: paddle.x, ballX: ball.x, ballY: ball.y, bricks: bricks.length };
});
const nextFrame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const unit = (page) => page.evaluate(() => document.querySelector('#stage').getBoundingClientRect().width / 360);

// Sends real touches through the browser. points: [{ x, y }], [] to lift.
async function touchscreen(page) {
  const session = await page.context().newCDPSession(page);
  return (type, points) => session.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((point, id) => ({ id, ...point })),
  });
}
const chromiumOnly = browserType.name() === 'chromium' ? play : (name) => test(name, { skip: 'needs Chromium touch control' }, () => {});

play('one tap launches the ball and it breaks a brick', PHONE, async (page) => {
  assert.equal(await page.textContent('#message'), 'Tap to launch');
  await page.touchscreen.tap(200, 600);
  assert.equal((await state(page)).status, 'playing');
  await page.waitForFunction(() => window.brickBreaker.bricks.length < 35);
  await page.waitForFunction(() => document.querySelector('#score').textContent !== 'Score 0');
  assert.equal(await page.textContent('#message'), '');
});

chromiumOnly('a drag from anywhere moves the paddle as far as the thumb, with no jump', PHONE, async (page) => {
  const touch = await touchscreen(page);
  const scale = await unit(page);
  for (const [x, y] of [[60, 640], [330, 30], [195, 300]]) {
    const start = (await state(page)).paddleX;
    await touch('touchStart', [{ x, y }]);
    assert.equal((await state(page)).paddleX, start, 'touching down does not move the paddle');
    const direction = x > 200 ? -1 : 1;
    for (const distance of [15, 30, 45]) {
      await touch('touchMove', [{ x: x + direction * distance, y }]);
      const moved = (await state(page)).paddleX - start;
      assert.ok(Math.abs(moved * scale - direction * distance) < 0.6, `moved ${moved * scale}, thumb ${direction * distance}`);
    }
    await touch('touchEnd', []);
    assert.equal((await state(page)).status, 'ready', 'a drag does not launch the ball');
    await page.evaluate(() => window.brickBreaker.movePaddleTo(180));
  }
});

chromiumOnly('the drawn paddle is under the thumb in the next frame', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await touch('touchStart', [{ x: 100, y: 600 }]);
  await touch('touchMove', [{ x: 200, y: 600 }]);
  // Finds the paddle's middle from the canvas itself.
  const drawn = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const canvas = document.querySelector('canvas');
    const scale = canvas.width / 360;
    const row = canvas.getContext('2d').getImageData(0, Math.round(446 * scale), canvas.width, 1).data;
    const lit = [];
    for (let x = 0; x < canvas.width; x++) if (row[x * 4] > 150) lit.push(x);
    done((lit[0] + lit.at(-1) + 1) / 2 / scale);
  }))));
  assert.ok(Math.abs(drawn - (await state(page)).paddleX) < 0.5);
  assert.ok(Math.abs(drawn - (180 + 100 / (await unit(page)))) < 0.7);
});

chromiumOnly('a second finger takes over without a jump', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await touch('touchStart', [{ x: 100, y: 600 }]);
  await touch('touchMove', [{ x: 130, y: 600 }]);
  const before = (await state(page)).paddleX;
  await touch('touchStart', [{ x: 130, y: 600 }, { x: 300, y: 500 }]);
  assert.equal((await state(page)).paddleX, before);
  await touch('touchMove', [{ x: 130, y: 600 }, { x: 280, y: 500 }]);
  const moved = ((await state(page)).paddleX - before) * (await unit(page));
  assert.ok(Math.abs(moved + 20) < 0.6, `moved ${moved}`);
});

chromiumOnly('lifting a thumb that was resting when the ball was lost does not relaunch', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await page.touchscreen.tap(200, 600);
  await touch('touchStart', [{ x: 200, y: 600 }]);
  await page.evaluate(() => Object.assign(window.brickBreaker.ball, { x: 20, y: 530, vx: 0, vy: 300 }));
  await page.waitForFunction(() => window.brickBreaker.lives === 2);
  await touch('touchEnd', []);
  assert.equal((await state(page)).status, 'ready');
  await page.touchscreen.tap(200, 600);
  assert.equal((await state(page)).status, 'playing');
});

chromiumOnly('dragging, double-tapping and pinching never scroll, zoom or reload', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await page.evaluate(() => { window.sameLoad = true; });
  const view = () => page.evaluate(() => [scrollX, scrollY, visualViewport.scale, visualViewport.offsetTop, document.scrollingElement.scrollTop, window.sameLoad]);
  const still = [0, 0, 1, 0, 0, true];

  await touch('touchStart', [{ x: 200, y: 100 }]);
  for (let y = 100; y <= 640; y += 60) await touch('touchMove', [{ x: 200, y }]);
  await touch('touchEnd', []);
  assert.deepEqual(await view(), still, 'pulling down');

  await page.touchscreen.tap(200, 300);
  await page.touchscreen.tap(200, 300);
  await page.waitForTimeout(400);
  assert.deepEqual(await view(), still, 'double tap');

  await touch('touchStart', [{ x: 180, y: 300 }, { x: 210, y: 300 }]);
  for (let d = 0; d <= 150; d += 30) await touch('touchMove', [{ x: 180 - d, y: 300 }, { x: 210 + d, y: 300 }]);
  await touch('touchEnd', []);
  assert.deepEqual(await view(), still, 'pinch');
});

play('the mouse moves the paddle directly and a click launches', COMPUTER, async (page) => {
  const box = await page.locator('#stage').boundingBox();
  await page.mouse.move(box.x + box.width * 0.25, 500);
  assert.ok(Math.abs((await state(page)).paddleX - 90) < 0.5);
  await page.mouse.move(5, 500);
  assert.equal((await state(page)).paddleX, 36, 'stops at the wall');
  await page.mouse.move(box.x + box.width / 2, 500);
  await page.mouse.down();
  await page.mouse.up();
  assert.equal((await state(page)).status, 'playing');
});

play('arrow keys move the paddle and Space launches', COMPUTER, async (page) => {
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.brickBreaker.paddle.x < 100);
  await page.keyboard.up('ArrowLeft');
  await nextFrame(page);
  const stopped = (await state(page)).paddleX;
  await page.waitForTimeout(100);
  assert.equal((await state(page)).paddleX, stopped, 'stops when the key is released');
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction((x) => window.brickBreaker.paddle.x > x + 50, stopped);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('Space');
  assert.equal((await state(page)).status, 'playing');
});

play('game over and level cleared both lead back to a new game', PHONE, async (page) => {
  for (const lives of [2, 1, 0]) {
    await page.touchscreen.tap(200, 600);
    await page.evaluate(() => Object.assign(window.brickBreaker.ball, { x: 20, y: 530, vx: 0, vy: 300 }));
    await page.waitForFunction((n) => document.querySelector('#lives').textContent === `Lives ${n}`, lives);
  }
  assert.match(await page.textContent('#message'), /^Game over/);
  await page.touchscreen.tap(200, 600);
  await nextFrame(page);
  assert.deepEqual([await page.textContent('#score'), await page.textContent('#lives')], ['Score 0', 'Lives 3']);

  await page.touchscreen.tap(200, 600);
  await page.evaluate(() => window.brickBreaker.bricks.splice(1));
  await page.evaluate(() => {
    const { ball, bricks: [brick] } = window.brickBreaker;
    Object.assign(ball, { x: brick.x + 20, y: brick.y + 60, vx: 0, vy: -300 });
  });
  await page.waitForFunction(() => document.querySelector('#message').textContent.startsWith('Level cleared'));
  await page.touchscreen.tap(200, 600);
  assert.equal((await state(page)).bricks, 35);
});

const SIZES = [[320, 568], [390, 664], [390, 844], [844, 390], [1920, 1080]];
for (const [width, height] of SIZES) {
  play(`everything fits at ${width}x${height}`, { ...PHONE, viewport: { width, height } }, async (page) => {
    const layout = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
      const text = [...document.querySelectorAll('#score, #lives, #message')];
      return {
        stage: box('#stage'),
        score: box('#score'),
        lives: box('#lives'),
        message: box('#message'),
        smallest: Math.min(...text.map((element) => parseFloat(getComputedStyle(element).fontSize))),
        scrolls: document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth,
      };
    });
    const { stage, score, lives, message } = layout;
    const scale = stage.width / 360;
    const slack = 0.51;
    assert.ok(stage.left >= -slack && stage.top >= -slack && stage.right <= width + slack && stage.bottom <= height + slack, JSON.stringify(stage));
    assert.ok(Math.abs(stage.height / stage.width - 1.5) < 0.01);
    assert.ok(score.bottom <= stage.top + 48 * scale + slack && score.top >= stage.top && score.right < lives.left);
    assert.ok(message.top > stage.top + 190 * scale && message.bottom < stage.top + 428 * scale, 'message sits between bricks and ball');
    assert.ok(layout.smallest >= 16);
    assert.equal(layout.scrolls, false);
    if (width === 390 && height === 664) {
      const below = height - (stage.top + 452 * scale);
      assert.ok(below >= 80, `${below} pixels below the paddle`);
    }
  });
}

for (const [width, height] of [[320, 568], [390, 844], [1920, 1080]]) {
  play(`the ball crosses the playfield at the same speed at ${width}x${height}`, { viewport: { width, height } }, async (page) => {
    const speed = await page.evaluate(() => new Promise((done) => {
      const game = window.brickBreaker;
      game.press();
      game.bricks.length = 0;
      Object.assign(game.ball, { x: 100, y: 60, vx: 0, vy: 300 });
      let first;
      requestAnimationFrame(function watch(time) {
        const { y } = game.drawnBall();
        if (!first && y > 70) first = { time, y };
        if (y > 420) done((y - first.y) / ((time - first.time) / 1000));
        else requestAnimationFrame(watch);
      });
    }));
    assert.ok(Math.abs(speed - 300) <= 6, `${speed} units per second`);
  });
}
