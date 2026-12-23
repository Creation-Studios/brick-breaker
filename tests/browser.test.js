// The game in a real browser. Uses Chromium; set BROWSER=webkit to use WebKit.
// art/ and audio/ are replaced by tests/stubs/. Set REAL=1 to use the game's own.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serve } from './serve.js';

const playwright = createRequire(import.meta.url)('playwright');
const browserType = playwright[process.env.BROWSER || 'chromium'];
const REAL = process.env.REAL === '1';

const PHONE = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };
const COMPUTER = { viewport: { width: 1920, height: 1080 } };
const KEY = 'brick-breaker';

let browser;
let stubSite;
let realSite;
before(async () => {
  stubSite = await serve(0, { stubs: true });
  realSite = await serve();
  browser = await browserType.launch();
});
after(async () => {
  await browser?.close();
  stubSite?.close();
  realSite?.close();
});

// Opens the game on its start screen, runs the test, and fails on any page
// error or outside request. Tests that read the stubs' records set `stubs`.
function visit(name, options, run, { stubs = false } = {}) {
  test(name, async () => {
    const site = REAL && !stubs ? realSite : stubSite;
    const context = await browser.newContext(options);
    try {
      const problems = [];
      context.on('page', (page) => {
        page.on('pageerror', (error) => problems.push(error.message));
        page.on('console', (entry) => { if (entry.type() === 'error') problems.push(entry.text()); });
        page.on('request', (request) => {
          const url = request.url();
          if (!url.startsWith(site.url) && !url.startsWith('data:')) problems.push(`outside request: ${url}`);
        });
      });
      const open = async () => {
        const page = await context.newPage();
        await page.goto(site.url);
        await page.waitForFunction(() => document.querySelector('#score')?.textContent.startsWith('Score'));
        return page;
      };
      await run(await open(), open);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
}

// The same, with Start already pressed.
function play(name, options, run, more) {
  visit(name, options, async (page, open) => {
    await press(page, '#new-game', options);
    await run(page, open);
  }, more);
}

const press = (page, selector, { hasTouch } = {}) => (hasTouch ? page.tap(selector) : page.click(selector));

const state = (page) => page.evaluate(() => {
  const { status, paused, level, lives, score, paddle, ball, bricks } = window.brickBreaker;
  return { status, paused, level, lives, score, paddleX: paddle.x, ballX: ball.x, ballY: ball.y, bricks: bricks.length };
});
const openScreen = (page) => page.evaluate(() => [...document.querySelectorAll('.screen')].filter((one) => one.checkVisibility()).map(({ id }) => id).join());
const waitForScreen = (page, id) => page.waitForSelector(`#${id}`, { state: 'visible' });
const saved = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
const nextFrame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const unit = (page) => page.evaluate(() => document.querySelector('#stage').getBoundingClientRect().width / 360);
const movePaddle = (page, x) => page.evaluate((to) => window.brickBreaker.movePaddleTo(to), x);

// Both need the ball in play. The rest happens by the game's own rules.
const dropBall = (page) => page.evaluate(() => Object.assign(window.brickBreaker.ball, { x: 20, y: 530, vx: 0, vy: 300 }));
const breakLastBrick = (page) => page.evaluate(() => {
  const { ball, bricks } = window.brickBreaker;
  const last = bricks.at(-1);
  bricks.splice(0, bricks.length, last);
  last.cracked = last.tough;
  Object.assign(ball, { x: last.x + 20, y: last.y + 50, vx: 0, vy: -300 });
});

// As the browser does when the player locks the phone or switches apps.
const setHidden = (page, hidden) => page.evaluate((value) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

// Sends real touches through the browser. points: [{ x, y }], [] to lift.
async function touchscreen(page) {
  const session = await page.context().newCDPSession(page);
  return (type, points) => session.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((point, id) => ({ id, ...point })),
  });
}
const isChromium = browserType.name() === 'chromium';
const chromiumOnly = isChromium ? play : (name) => test(name, { skip: 'needs Chromium touch control' }, () => {});

// --- Playing ---

visit('two taps from opening the page, the ball is moving, and it breaks a brick', PHONE, async (page) => {
  assert.equal(await openScreen(page), 'start');
  assert.equal(await page.isVisible('#continue'), false, 'nothing to continue yet');
  await page.tap('#new-game');
  assert.equal(await openScreen(page), '');
  await nextFrame(page);
  assert.equal(await page.textContent('#message'), 'Tap to launch');
  await page.touchscreen.tap(200, 600);
  assert.equal((await state(page)).status, 'playing');
  await page.waitForFunction(() => window.brickBreaker.bricks.length < 35);
  await page.waitForFunction(() => document.querySelector('#score').textContent !== 'Score 0');
  assert.equal(await page.textContent('#message'), '');
});

// --- Touch ---

chromiumOnly('a drag from anywhere moves the paddle twice as far as the thumb, with no jump', PHONE, async (page) => {
  const touch = await touchscreen(page);
  const scale = await unit(page);
  assert.equal(await page.evaluate(() => window.brickBreaker.settings.paddle.touchGain), 2);
  for (const [x, y] of [[60, 640], [230, 20], [195, 300]]) {
    const start = (await state(page)).paddleX;
    await touch('touchStart', [{ x, y }]);
    assert.equal((await state(page)).paddleX, start, 'touching down does not move the paddle');
    const direction = x > 200 ? -1 : 1;
    for (const distance of [15, 30, 45]) {
      await touch('touchMove', [{ x: x + direction * distance, y }]);
      const moved = (await state(page)).paddleX - start;
      assert.ok(Math.abs(moved * scale - 2 * direction * distance) < 1, `moved ${moved * scale}, thumb ${direction * distance}`);
    }
    await touch('touchEnd', []);
    assert.equal((await state(page)).status, 'ready', 'a drag does not launch the ball');
    await movePaddle(page, 180);
  }
});

chromiumOnly('the ratio is the same for a slow drag and a fast one, and follows the setting', PHONE, async (page) => {
  const touch = await touchscreen(page);
  const scale = await unit(page);
  const drag = async (steps) => {
    await movePaddle(page, 180);
    await touch('touchStart', [{ x: 100, y: 600 }]);
    for (let i = 1; i <= steps; i++) await touch('touchMove', [{ x: 100 + (50 * i) / steps, y: 600 }]);
    await touch('touchEnd', []);
    return ((await state(page)).paddleX - 180) * scale;
  };
  for (const steps of [1, 50]) {
    const moved = await drag(steps);
    assert.ok(Math.abs(moved - 100) < 1, `${steps} steps: ${moved}`);
  }
  await page.evaluate(() => { window.brickBreaker.settings.paddle.touchGain = 1.6; });
  const moved = await drag(10);
  assert.ok(Math.abs(moved - 80) < 1, `at 1.6: ${moved}`);
});

chromiumOnly('from one wall, a 160-pixel drag reaches the other and a 150-pixel drag does not', PHONE, async (page) => {
  const touch = await touchscreen(page);
  for (const [distance, reaches] of [[160, true], [150, false]]) {
    for (const [from, to, direction] of [[36, 324, 1], [324, 36, -1]]) {
      await movePaddle(page, from);
      const x = direction > 0 ? 100 : 300;
      await touch('touchStart', [{ x, y: 600 }]);
      await touch('touchMove', [{ x: x + direction * distance, y: 600 }]);
      await touch('touchEnd', []);
      const { paddleX } = await state(page);
      assert.equal(paddleX === to, reaches, `${distance} pixels from ${from} ended at ${paddleX}`);
    }
  }
});

// Finds the paddle's middle from the canvas itself, in the next drawn frame.
const drawnPaddle = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
  const canvas = document.querySelector('canvas');
  const scale = canvas.width / 360;
  const row = canvas.getContext('2d').getImageData(0, Math.round(446 * scale), canvas.width, 1).data;
  const lit = [];
  for (let x = Math.ceil(4 * scale); x < canvas.width - 4 * scale; x++) if (row[x * 4] > 150) lit.push(x);
  done((lit[0] + lit.at(-1) + 1) / 2 / scale);
}))));

chromiumOnly('the drawn paddle has moved twice as far as the thumb in the next frame', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await touch('touchStart', [{ x: 100, y: 600 }]);
  await touch('touchMove', [{ x: 160, y: 600 }]);
  const drawn = await drawnPaddle(page);
  assert.ok(Math.abs(drawn - (await state(page)).paddleX) < 0.5);
  assert.ok(Math.abs(drawn - (180 + 120 / (await unit(page)))) < 0.9, `drawn at ${drawn}`);
});

chromiumOnly('past a wall the paddle stays, then turns back with the thumb in the next frame', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await touch('touchStart', [{ x: 100, y: 600 }]);
  for (const x of [200, 300, 380]) await touch('touchMove', [{ x, y: 600 }]);
  assert.equal((await state(page)).paddleX, 324);
  await touch('touchMove', [{ x: 360, y: 600 }]);
  const expected = 324 - 40 / (await unit(page));
  const drawn = await drawnPaddle(page);
  assert.ok(Math.abs(drawn - expected) < 0.9, `drawn at ${drawn}, expected ${expected}`);
});

chromiumOnly('a second finger takes over without a jump', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await touch('touchStart', [{ x: 100, y: 600 }]);
  await touch('touchMove', [{ x: 130, y: 600 }]);
  const start = (await state(page)).paddleX;
  await touch('touchStart', [{ x: 130, y: 600 }, { x: 300, y: 500 }]);
  assert.equal((await state(page)).paddleX, start);
  await touch('touchMove', [{ x: 130, y: 600 }, { x: 280, y: 500 }]);
  const moved = ((await state(page)).paddleX - start) * (await unit(page));
  assert.ok(Math.abs(moved + 40) < 1, `moved ${moved}`);
});

chromiumOnly('lifting a thumb that was resting when the ball was lost does not relaunch', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await page.touchscreen.tap(200, 600);
  await touch('touchStart', [{ x: 200, y: 600 }]);
  await dropBall(page);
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

// --- Mouse and keyboard ---

play('the mouse puts the middle of the paddle at the pointer, and a click launches', COMPUTER, async (page) => {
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

play('arrow keys move the paddle at 480 units per second, and Space launches', COMPUTER, async (page) => {
  await movePaddle(page, 324);
  await page.keyboard.down('ArrowLeft');
  const speed = await page.evaluate(() => new Promise((done) => {
    let first;
    requestAnimationFrame(function watch(time) {
      const { x } = window.brickBreaker.paddle;
      if (!first && x < 310) first = { time, x };
      if (x < 100) done((first.x - x) / ((time - first.time) / 1000));
      else requestAnimationFrame(watch);
    });
  }));
  assert.ok(Math.abs(speed - 480) < 15, `${speed} units per second`);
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

// --- Screens ---

// Goes through every screen and option with one kind of control.
async function wholeGame(page, choose, launch) {
  await choose('#start .mute');
  assert.equal(await page.getAttribute('#start .mute', 'aria-pressed'), 'true');
  await choose('#new-game');
  for (const level of [0, 1, 2]) {
    assert.deepEqual([(await state(page)).level, (await state(page)).status], [level, 'ready']);
    await launch();
    assert.equal((await state(page)).status, 'playing');
    await choose('#pause');
    assert.equal(await openScreen(page), 'paused');
    await choose('#paused .motion');
    await choose('#resume');
    assert.equal(await openScreen(page), '');
    await breakLastBrick(page);
    await waitForScreen(page, level < 2 ? 'cleared' : 'win');
    if (level < 2) await choose('#next-level');
  }
  await choose('#win .again');
  assert.deepEqual([await openScreen(page), (await state(page)).level, (await state(page)).score], ['', 0, 0]);
  await page.evaluate(() => { window.brickBreaker.lives = 1; });
  await launch();
  await dropBall(page);
  await waitForScreen(page, 'gameover');
  await choose('#gameover .again');
  const { level, lives, score, status } = await state(page);
  assert.deepEqual([await openScreen(page), level, lives, score, status], ['', 0, 3, 0, 'ready']);
}

visit('the whole game works by touch alone', PHONE, (page) => wholeGame(
  page,
  (selector) => page.tap(selector),
  () => page.touchscreen.tap(200, 600),
));

visit('the whole game works by mouse alone', COMPUTER, (page) => wholeGame(
  page,
  (selector) => page.click(selector),
  () => page.mouse.click(960, 700),
));

visit('the whole game works by keyboard alone', COMPUTER, (page) => wholeGame(
  page,
  async (selector) => {
    for (let i = 0; i < 12; i++) {
      if (await page.evaluate((one) => document.activeElement.matches(one), selector)) {
        await page.keyboard.press('Enter');
        return;
      }
      await page.keyboard.press('Tab');
    }
    assert.fail(`Tab never reached ${selector}`);
  },
  async () => {
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('Space');
  },
));

visit('each screen opens on its main button, so Enter moves on', COMPUTER, async (page) => {
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  assert.equal((await state(page)).status, 'playing');
  await page.keyboard.press('KeyP');
  assert.equal(await openScreen(page), 'paused');
  await page.keyboard.press('Enter');
  assert.equal(await openScreen(page), '');
  await page.keyboard.press('Escape');
  assert.equal(await openScreen(page), 'paused');
  await page.keyboard.press('KeyP');
  assert.equal(await openScreen(page), '');
  await breakLastBrick(page);
  await waitForScreen(page, 'cleared');
  await page.keyboard.press('Enter');
  assert.equal((await state(page)).level, 1);
});

play('losing the last life shows game over, and playing again starts fresh', PHONE, async (page) => {
  for (const lives of [2, 1, 0]) {
    await page.touchscreen.tap(200, 600);
    await dropBall(page);
    await page.waitForFunction((n) => document.querySelector('#lives').textContent === `Lives ${n}`, lives);
  }
  await waitForScreen(page, 'gameover');
  await page.tap('#gameover .again');
  await nextFrame(page);
  assert.deepEqual([await page.textContent('#score'), await page.textContent('#lives'), await page.textContent('#level')], ['Score 0', 'Lives 3', 'Level 1']);
  assert.equal((await state(page)).bricks, 35);
});

play('clearing a level carries score and lives to the next', PHONE, async (page) => {
  await page.evaluate(() => Object.assign(window.brickBreaker, { score: 340, lives: 2 }));
  await page.touchscreen.tap(200, 600);
  await breakLastBrick(page);
  await waitForScreen(page, 'cleared');
  assert.equal(await page.textContent('#cleared h1'), 'Level 1 cleared');
  assert.equal(await page.textContent('#cleared .result'), 'Score 350\nBest 350');
  await page.tap('#next-level');
  const { level, score, lives, bricks } = await state(page);
  assert.deepEqual([level, score, lives, bricks], [1, 350, 2, 25]);
});

play('taps and keys on an open screen never move the paddle or launch the ball', PHONE, async (page) => {
  await page.tap('#pause');
  const start = await state(page);
  await page.touchscreen.tap(10, 300);
  await page.touchscreen.tap(380, 650);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowLeft');
  await page.tap('#resume');
  await nextFrame(page);
  assert.deepEqual(await state(page), { ...start, paused: false });
});

chromiumOnly('a thumb still down when a screen opens does nothing after it closes', PHONE, async (page) => {
  const touch = await touchscreen(page);
  await touch('touchStart', [{ x: 200, y: 600 }]);
  await setHidden(page, true);
  await setHidden(page, false);
  await page.evaluate(() => document.querySelector('#resume').click());
  await touch('touchEnd', []);
  assert.equal((await state(page)).status, 'ready');
});

// --- Pausing ---

play('pause freezes the ball where it is, and resume carries on', PHONE, async (page) => {
  await page.touchscreen.tap(200, 600);
  await page.waitForFunction(() => window.brickBreaker.ball.y < 350);
  await page.tap('#pause');
  const look = () => page.evaluate(() => [JSON.stringify(window.brickBreaker.ball), document.querySelector('canvas').toDataURL()]);
  const before = await look();
  await page.waitForTimeout(400);
  assert.deepEqual(await look(), before, 'same ball, same picture');
  const [resumedAt, later] = await page.evaluate(() => {
    const { ball } = window.brickBreaker;
    document.querySelector('#resume').click();
    const at = { x: ball.x, y: ball.y };
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done([at, { x: ball.x, y: ball.y }]))));
  });
  const { x, y } = JSON.parse(before[0]);
  assert.deepEqual(resumedAt, { x, y });
  assert.ok(Math.hypot(later.x - x, later.y - y) < 40, 'no jump for the time spent paused');
  await page.waitForFunction((from) => window.brickBreaker.ball.y !== from, y);
});

for (const launched of [true, false]) {
  play(`hiding the page pauses until Resume, with the ball ${launched ? 'moving' : 'waiting'}`, PHONE, async (page) => {
    if (launched) await page.touchscreen.tap(200, 600);
    await setHidden(page, true);
    const hidden = await state(page);
    assert.equal(hidden.paused, true);
    await setHidden(page, false);
    await page.waitForTimeout(300);
    assert.deepEqual(await state(page), hidden, 'still paused after coming back');
    assert.equal(await openScreen(page), 'paused');
    await page.tap('#resume');
    assert.equal((await state(page)).paused, false);
  });
}

visit('hiding the page on another screen leaves that screen open', PHONE, async (page) => {
  await setHidden(page, true);
  await setHidden(page, false);
  assert.equal(await openScreen(page), 'start');
});

play('nothing is drawn while paused except after the screen turns, and no time passes', PHONE, async (page) => {
  await page.touchscreen.tap(200, 600);
  await page.tap('#pause');
  await nextFrame(page);
  const calls = () => page.evaluate(() => [window.calls.frame, window.calls.seconds]);
  const [frames, seconds] = await calls();
  await page.waitForTimeout(200);
  assert.deepEqual(await calls(), [frames, seconds]);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction((n) => window.calls.frame > n, frames);
  assert.equal((await calls())[1], seconds);
}, { stubs: true });

// --- Saving ---

play('closing during level 2 or 3 and continuing restores that level as it began', PHONE, async (page, open) => {
  await page.evaluate(() => Object.assign(window.brickBreaker, { score: 340, lives: 2 }));
  for (const [level, score] of [[1, 350], [2, 360]]) {
    await page.touchscreen.tap(200, 600);
    await breakLastBrick(page);
    await waitForScreen(page, 'cleared');
    await page.tap('#next-level');
    assert.equal((await state(page)).level, level);

    // Change things within the level, then close and reopen.
    await page.touchscreen.tap(200, 600);
    await dropBall(page);
    await page.waitForFunction(() => window.brickBreaker.lives === 1);
    await page.close();
    page = await open();
    assert.equal(await page.textContent('#continue'), `Continue level ${level + 1}`);
    assert.equal(await page.textContent('#new-game'), 'New game');
    await page.tap('#continue');
    const now = await state(page);
    assert.deepEqual([now.level, now.score, now.lives, now.status], [level, score, 2, 'ready']);
  }
});

play('closing on the level cleared screen continues at the next level', PHONE, async (page, open) => {
  await page.touchscreen.tap(200, 600);
  await breakLastBrick(page);
  await page.waitForFunction(() => window.brickBreaker.status === 'cleared');
  await page.close();
  const again = await open();
  await again.tap('#continue');
  assert.equal((await state(again)).level, 1);
});

play('game over, a win and a new game each end the saved run and keep the best score', PHONE, async (page, open) => {
  const run = { level: 2, score: 500, lives: 1 };
  const setUp = async () => {
    await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [KEY, { best: 700, run }]);
    await page.close();
    page = await open();
  };
  await setUp();
  await page.tap('#continue');
  await page.touchscreen.tap(200, 600);
  await dropBall(page);
  await waitForScreen(page, 'gameover');
  assert.deepEqual([(await saved(page)).run, (await saved(page)).best], [null, 700]);

  await setUp();
  await page.tap('#continue');
  await page.touchscreen.tap(200, 600);
  await breakLastBrick(page);
  await waitForScreen(page, 'win');
  assert.deepEqual([(await saved(page)).run, (await saved(page)).best], [null, 700]);

  await setUp();
  await page.tap('#new-game');
  assert.deepEqual([(await saved(page)).run, (await state(page)).level, (await state(page)).score], [null, 0, 0]);
});

play('best score, mute, volume and reduced motion survive closing and reopening', PHONE, async (page, open) => {
  await page.touchscreen.tap(200, 600);
  await page.waitForFunction(() => window.brickBreaker.score > 0);
  await page.tap('#pause');
  const { score } = await state(page);
  await page.tap('#paused .mute');
  await page.tap('#paused .motion');
  await page.fill('#paused .volume input', '35');
  await page.close();

  const again = await open();
  assert.equal(await again.textContent('#start .best'), `Best ${score}`);
  assert.equal(await again.getAttribute('#start .mute', 'aria-pressed'), 'true');
  assert.equal(await again.getAttribute('#start .motion', 'aria-pressed'), 'true');
  assert.equal(await again.inputValue('#start .volume input'), '35');
});

play('the best score only goes up', PHONE, async (page) => {
  await page.evaluate(() => { window.brickBreaker.score = 990; });
  await page.touchscreen.tap(200, 600);
  await page.waitForFunction(() => window.brickBreaker.score >= 1000);
  const { best } = await saved(page);
  await page.evaluate(() => { window.brickBreaker.lives = 1; });
  await dropBall(page);
  await waitForScreen(page, 'gameover');
  await page.tap('#gameover .again');
  await page.touchscreen.tap(200, 600);
  await page.waitForFunction(() => window.brickBreaker.score > 0);
  assert.equal((await saved(page)).best, best);
});

visit('unusable saved data is ignored', PHONE, async (page, open) => {
  const bad = ['{', '7', 'null', '{"best":-5,"volume":900,"muted":"yes","run":{"level":9,"score":1,"lives":1}}', '{"run":{"level":1,"score":10,"lives":0}}'];
  for (const text of bad) {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, text]);
    await page.close();
    page = await open();
    assert.equal(await page.isVisible('#continue'), false, text);
    assert.equal(await page.textContent('#start .best'), 'Best 0', text);
    assert.equal(await page.inputValue('#start .volume input'), '100', text);
  }
});

for (const [how, block] of [
  ['refuses all storage', () => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } })],
  ['refuses to write', () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; }],
]) {
  visit(`the game plays on when the browser ${how}`, PHONE, async (page) => {
    await page.addInitScript(block);
    await page.reload();
    await waitForScreen(page, 'start');
    await wholeGame(page, (selector) => page.tap(selector), () => page.touchscreen.tap(200, 600));
  });
}

// --- Sound, art and options ---

const named = (page, name) => page.evaluate((one) => window.calls.log.filter((call) => call.name === one), name);
const lastValue = async (page, name) => (await named(page, name)).at(-1).value;

play('each event reaches the art and the sound in the same frame', PHONE, async (page) => {
  await page.touchscreen.tap(200, 600);
  await page.waitForFunction(() => window.brickBreaker.score > 0);
  await page.evaluate(() => { window.brickBreaker.lives = 1; });
  await dropBall(page);
  await waitForScreen(page, 'gameover');
  const art = await named(page, 'art');
  const sound = await named(page, 'sound');
  const plain = (calls) => calls.map(({ frame, event }) => [frame, event]);
  assert.deepEqual(plain(art), plain(sound));
  const types = art.map(({ event }) => event.type);
  for (const type of ['launch', 'brick', 'lost', 'gameover']) assert.ok(types.includes(type), type);
  assert.equal(art.find(({ event }) => event.type === 'lost').event.lives, 0);
}, { stubs: true });

play('a new game and each new level clear leftover effects', PHONE, async (page) => {
  assert.equal((await named(page, 'reset')).length, 1);
  await page.touchscreen.tap(200, 600);
  await breakLastBrick(page);
  await waitForScreen(page, 'cleared');
  await page.tap('#next-level');
  assert.equal((await named(page, 'reset')).length, 2);
}, { stubs: true });

visit('the Start tap and every later tap and key try to turn sound on', PHONE, async (page) => {
  assert.equal((await named(page, 'unlock')).length, 0);
  await page.tap('#new-game');
  const afterStart = (await named(page, 'unlock')).length;
  assert.ok(afterStart > 0);
  await page.tap('#pause');
  const afterPause = (await named(page, 'unlock')).length;
  await page.tap('#resume');
  const afterResume = (await named(page, 'unlock')).length;
  await page.keyboard.press('Space');
  assert.ok(afterResume > afterPause && (await named(page, 'unlock')).length > afterResume);
  assert.equal((await named(page, 'stop')).length, 1, 'pausing stops the sound');
}, { stubs: true });

chromiumOnly('mute and volume work on both screens, and a thumb can slide the volume', PHONE, async (page, open) => {
  await page.close();
  page = await open();
  assert.deepEqual([await lastValue(page, 'setMuted'), await lastValue(page, 'setVolume')], [false, 1]);
  await page.tap('#start .mute');
  assert.equal(await lastValue(page, 'setMuted'), true);

  const touch = await touchscreen(page);
  const slider = await page.locator('#start .volume input').boundingBox();
  const y = slider.y + slider.height / 2;
  await touch('touchStart', [{ x: slider.x + slider.width - 8, y }]);
  await touch('touchMove', [{ x: slider.x + slider.width / 2, y }]);
  await touch('touchEnd', []);
  assert.ok(Math.abs((await lastValue(page, 'setVolume')) - 0.5) <= 0.1, `volume ${await lastValue(page, 'setVolume')}`);

  await page.tap('#new-game');
  await page.tap('#pause');
  assert.equal(await page.getAttribute('#paused .mute', 'aria-pressed'), 'true');
  assert.equal(await page.inputValue('#paused .volume input'), String(Math.round((await lastValue(page, 'setVolume')) * 100)));
  await page.tap('#paused .mute');
  assert.equal(await lastValue(page, 'setMuted'), false);
}, { stubs: true });

visit('reduced motion follows the device until the player changes it', PHONE, async (page, open) => {
  const pressed = () => page.getAttribute('#start .motion', 'aria-pressed');
  const follow = async (setting, value) => {
    await page.emulateMedia({ reducedMotion: setting });
    await page.waitForFunction((wanted) => document.querySelector('#start .motion').getAttribute('aria-pressed') === wanted, String(value));
    assert.equal(await lastValue(page, 'setReducedMotion'), value);
  };
  assert.equal(await pressed(), 'false');
  await follow('reduce', true);
  await follow('no-preference', false);
  await follow('reduce', true);

  await page.tap('#start .motion');
  assert.deepEqual([await pressed(), await lastValue(page, 'setReducedMotion')], ['false', false]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nextFrame(page);
  assert.equal(await pressed(), 'false', 'the choice wins over the device');
  await page.close();
  page = await open();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nextFrame(page);
  assert.equal(await pressed(), 'false', 'and is remembered');
}, { stubs: true });

// --- Layout ---

// Measures everything visible in `selector`: whether it fits, overlaps or is too small.
const measure = (page, selector) => page.evaluate((root) => {
  const parts = [...document.querySelectorAll(root)].filter((one) => one.checkVisibility() && (one.textContent || one.tagName === 'INPUT'));
  const boxes = parts.map((one) => {
    const { left, top, right, bottom, width, height } = one.getBoundingClientRect();
    return { name: one.id || one.className || one.tagName, control: one.matches('button, input'), size: parseFloat(getComputedStyle(one).fontSize), left, top, right, bottom, width, height };
  });
  const problems = [];
  boxes.forEach((a, i) => {
    if (a.left < -0.5 || a.top < -0.5 || a.right > innerWidth + 0.5 || a.bottom > innerHeight + 0.5) problems.push(`${a.name} is off the screen`);
    if (a.control && (a.width < 44 || a.height < 44)) problems.push(`${a.name} is ${a.width} by ${a.height}`);
    if (a.name !== 'INPUT' && a.size < 16) problems.push(`${a.name} has ${a.size}px text`);
    for (const b of boxes.slice(i + 1)) {
      if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) problems.push(`${a.name} overlaps ${b.name}`);
    }
  });
  const { scrollingElement } = document;
  if (scrollingElement.scrollHeight > innerHeight || scrollingElement.scrollWidth > innerWidth) problems.push('the page scrolls');
  return { count: boxes.length, problems };
}, selector);

const SIZES = [[320, 568], [390, 664], [390, 844], [844, 390], [1920, 1080]];
for (const [width, height] of SIZES) {
  play(`everything fits during play at ${width}x${height}`, { ...PHONE, viewport: { width, height } }, async (page) => {
    await nextFrame(page);
    const { count, problems } = await measure(page, '#level, #pause, #score, #lives, #message');
    assert.deepEqual([count, problems], [5, []]);
    const { stage, score, message, pause, level } = await page.evaluate(() => Object.fromEntries(
      ['stage', 'score', 'message', 'pause', 'level'].map((id) => [id, document.querySelector(`#${id}`).getBoundingClientRect().toJSON()]),
    ));
    const scale = stage.width / 360;
    const slack = 0.51;
    assert.ok(stage.left >= -slack && stage.top >= -slack && stage.right <= width + slack && stage.bottom <= height + slack, JSON.stringify(stage));
    assert.ok(Math.abs(stage.height / stage.width - 1.5) < 0.01);
    for (const box of [pause, level]) {
      const outside = box.bottom <= stage.top + slack || box.right <= stage.left + slack || box.left >= stage.right - slack;
      assert.ok(outside, `on the playfield: ${JSON.stringify(box)}`);
    }
    assert.ok(score.bottom <= stage.top + 48 * scale + slack && score.top >= stage.top);
    assert.ok(message.top > stage.top + 238 * scale && message.bottom < stage.top + 428 * scale, 'message sits between bricks and ball');
    if (width === 390 && height === 664) {
      const below = height - (stage.top + 452 * scale);
      assert.ok(below >= 80, `${below} pixels below the paddle`);
    }
  });

  visit(`all five screens fit at ${width}x${height}`, { ...PHONE, viewport: { width, height } }, async (page, open) => {
    const seen = [];
    const check = async (id) => {
      await waitForScreen(page, id);
      const { count, problems } = await measure(page, ['h1', 'p', 'button', '.volume span', 'input'].map((part) => `#${id} ${part}`).join());
      assert.deepEqual(problems, [], id);
      seen.push([id, count]);
    };
    // The fullest start screen has a game to continue.
    await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [KEY, { best: 99990, run: { level: 1, score: 12340, lives: 3 } }]);
    await page.close();
    page = await open();
    await check('start');
    await page.tap('#continue');
    const launch = () => page.touchscreen.tap(width / 2, height * 0.8);
    await page.tap('#pause');
    await check('paused');
    await page.tap('#resume');
    await launch();
    await breakLastBrick(page);
    await check('cleared');
    await page.tap('#next-level');
    await launch();
    await breakLastBrick(page);
    await check('win');
    await page.tap('#win .again');
    await page.evaluate(() => { window.brickBreaker.lives = 1; });
    await launch();
    await dropBall(page);
    await check('gameover');
    assert.deepEqual(seen, [['start', 9], ['paused', 6], ['cleared', 3], ['win', 3], ['gameover', 3]]);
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
