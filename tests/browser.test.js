// The game in a real browser. Uses Chromium; set BROWSER=webkit to use WebKit.
// A few tests swap art/ and audio/ for tests/stubs/, which records every call.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serve } from './serve.js';

const playwright = createRequire(import.meta.url)('playwright');
const browserType = playwright[process.env.BROWSER || 'chromium'];

const PHONE = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };
const COMPUTER = { viewport: { width: 1920, height: 1080 } };
const KEY = 'brick-breaker';
const HUB = 'https://creation-studios.github.io/'; // where the Games button goes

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
// Tests that leave for the hub set `hub`: that one address is then allowed, and
// answered here, so nothing reaches the live site.
function visit(name, options, run, { stubs = false, hub = false } = {}) {
  test(name, async () => {
    const site = stubs ? stubSite : realSite;
    const context = await browser.newContext(options);
    try {
      if (hub) await context.route(HUB, answerHub);
      const problems = [];
      context.on('page', (page) => {
        page.on('pageerror', (error) => problems.push(error.message));
        page.on('console', (entry) => { if (entry.type() === 'error') problems.push(entry.text()); });
        page.on('request', (request) => {
          const url = request.url();
          if (hub && url === HUB) return;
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

const answerHub = (route) => route.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,"><h1>Hub</h1>' });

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

// --- Leaving for the games hub ---

const save = (page, value) => page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)), [KEY, value]);
const startBall = (page) => page.evaluate(() => window.brickBreaker.press());

async function tabTo(page, selector) {
  for (let i = 0; i < 12; i++) {
    if (await page.evaluate((one) => document.activeElement.matches(one), selector)) return;
    await page.keyboard.press('Tab');
  }
  assert.fail(`Tab never reached ${selector}`);
}

// Every state the player can leave from. Each starts from the start screen.
const begin = (page) => page.evaluate(() => document.querySelector('#new-game').click());
const LEAVE_FROM = {
  'the start screen': async () => {},
  'the ball waiting': begin,
  'the ball moving': async (page) => {
    await begin(page);
    await startBall(page);
  },
  'the moment after a level ends': async (page) => {
    await begin(page);
    await page.evaluate(() => { window.brickBreaker.settings.endDelay = 60; }); // half a second is too short to be sure of
    await startBall(page);
    await breakLastBrick(page);
    await page.waitForFunction(() => window.brickBreaker.status === 'cleared');
    assert.equal(await openScreen(page), '');
  },
  'the paused screen': async (page) => {
    await begin(page);
    await page.keyboard.press('KeyP');
    await waitForScreen(page, 'paused');
  },
  'the level cleared screen': async (page) => {
    await begin(page);
    await startBall(page);
    await breakLastBrick(page);
    await waitForScreen(page, 'cleared');
  },
  'the game over screen': async (page) => {
    await begin(page);
    await page.evaluate(() => { window.brickBreaker.lives = 1; });
    await startBall(page);
    await dropBall(page);
    await waitForScreen(page, 'gameover');
  },
  'the you win screen': async (page) => {
    await save(page, { run: { level: 2, score: 0, lives: 3 } });
    await page.reload();
    await page.waitForSelector('#continue', { state: 'visible' });
    await page.evaluate(() => document.querySelector('#continue').click());
    await startBall(page);
    await breakLastBrick(page);
    await waitForScreen(page, 'win');
  },
};
for (const [how, options, use] of [
  ['touch', PHONE, (page) => page.tap('#games')],
  ['mouse', COMPUTER, (page) => page.click('#games')],
  ['Enter', COMPUTER, async (page) => { await tabTo(page, '#games'); await page.keyboard.press('Enter'); }],
  ['Space', COMPUTER, async (page) => { await tabTo(page, '#games'); await page.keyboard.press('Space'); }],
]) {
  for (const [where, reach] of Object.entries(LEAVE_FROM)) {
    visit(`Games opens the hub in the same tab, by ${how} from ${where}`, options, async (page) => {
      page.on('dialog', () => assert.fail('it asked a question'));
      await reach(page);
      await use(page);
      await page.waitForURL(HUB);
      assert.equal(await page.textContent('h1'), 'Hub');
      assert.equal(page.context().pages().length, 1, 'no new tab');
    }, { hub: true });
  }
}

visit('the Games button is named for screen readers, and Tab shows its focus ring', COMPUTER, async (page) => {
  assert.equal(await page.getByRole('button', { name: 'Back to games', exact: true }).getAttribute('id'), 'games');
  assert.equal(await page.textContent('#games'), '← Games');
  await tabTo(page, '#games');
  assert.equal(await ring(page), 'solid');
});

for (const level of [1, 2]) {
  visit(`leaving during level ${level + 1} and coming back continues that level as it began`, PHONE, async (page) => {
    const run = { level, score: 350, lives: 2 };
    const options = { muted: true, volume: 35, reducedMotion: true };
    await save(page, { best: 700, run, ...options });
    await page.reload();
    await page.tap('#continue');
    await launch(page);
    await dropBall(page);
    await page.waitForFunction(() => window.brickBreaker.lives === 1);
    await launch(page);
    await page.tap('#games');
    await page.waitForURL(HUB);
    await page.goBack();
    // A browser may keep the page as it was, paused, or load it again.
    await page.waitForFunction(() => window.brickBreaker?.paused);
    const back = await state(page);
    await page.waitForTimeout(300);
    assert.deepEqual(await state(page), back, 'nothing moves');
    assert.match(await openScreen(page), /^(start|paused)$/);
    assert.deepEqual(await saved(page), { best: 700, run, ...options });

    await page.reload();
    assert.equal(await page.textContent('#continue'), `Continue level ${level + 1}`);
    await page.tap('#continue');
    const now = await state(page);
    assert.deepEqual([now.level, now.score, now.lives, now.status], [level, 350, 2, 'ready']);
  }, { hub: true });
}

play('leaving during level 1 keeps the best score and offers no Continue', PHONE, async (page, open) => {
  await launch(page);
  await page.waitForFunction(() => window.brickBreaker.score > 0);
  await page.tap('#games');
  await page.waitForURL(HUB);
  page = await open();
  const { best } = await saved(page);
  assert.ok(best > 0);
  assert.equal(await page.textContent('#start .best'), `Best ${best}`);
  assert.equal(await page.isVisible('#continue'), false);
}, { hub: true });

// Continues level 2 on the last life with Games focused, runs `reach`, then holds
// the key for about 0.9 seconds while the hub loads slowly. Checks that the hub
// opens, goes back, and returns what the page looked like from the press on.
async function holdOnGames(page, key, reach) {
  let answer;
  const slow = new Promise((resolve) => { answer = resolve; });
  // Requests the browser has since given up on can't be answered.
  await page.route(HUB, async (route) => { await slow; await answerHub(route).catch(() => {}); });
  await save(page, { best: 700, run: { level: 1, score: 350, lives: 1 } });
  await page.reload();
  await page.click('#continue');
  await tabTo(page, '#games');
  // Playwright can't look at a page that is on its way to another, so the page
  // keeps its own record from the press until it closes.
  await page.evaluate(() => {
    const seen = [];
    document.querySelector('#games').addEventListener('click', () => {
      if (seen.length) return;
      const look = () => {
        const { paused, status, ball } = window.brickBreaker;
        seen.push({ paused, status, x: ball.x, y: ball.y, focused: document.activeElement.id });
      };
      look();
      setInterval(look, 10);
    });
    addEventListener('pagehide', () => sessionStorage.setItem('seen', JSON.stringify(seen)));
  });
  await startBall(page);
  await reach(page);
  for (let i = 0; i < 18; i++) {
    await page.keyboard.down(key); // the first press, then the key repeating
    await page.waitForTimeout(50);
  }
  await page.keyboard.up(key);
  answer();
  await page.waitForURL(HUB);
  await page.goBack();
  await page.waitForFunction(() => window.brickBreaker?.paused);
  const seen = await page.evaluate(() => JSON.parse(sessionStorage.getItem('seen')));
  assert.ok(seen.length > 20, `only ${seen.length} looks`);
  return seen;
}

for (const key of ['Enter', 'Space']) {
  visit(`while the hub loads slowly, the ball stays stopped, even with ${key} held down`, COMPUTER, async (page) => {
    // The last life, lost in under half a second if the ball isn't stopped.
    const seen = await holdOnGames(page, key, async () => {
      await dropBall(page);
      await page.evaluate(() => { window.brickBreaker.ball.y = 430; });
    });
    assert.equal(new Set(seen.map((one) => JSON.stringify(one))).size, 1, 'nothing changed while the hub loaded');
    const { paused, status, focused } = seen[0];
    assert.deepEqual([paused, status, focused], [true, 'playing', 'games']);
    const { best, run } = await saved(page);
    assert.deepEqual([best, run], [700, { level: 1, score: 350, lives: 1 }]);
    assert.equal(await page.isVisible('#continue'), true);
  }, { hub: true });

  // The end screen opens during the hold and takes the focus. The key may then
  // press its button, but the hub still opens and nothing saved changes.
  for (const [what, end, status, run] of [
    ['a level ends', breakLastBrick, 'cleared', { level: 2, score: 360, lives: 1 }],
    ['Game over', dropBall, 'gameover', null],
  ]) {
    visit(`holding ${key} on Games just after ${what} opens a slow hub and changes nothing saved`, COMPUTER, async (page) => {
      const seen = await holdOnGames(page, key, async () => {
        await end(page);
        await page.waitForFunction((wanted) => window.brickBreaker.status === wanted, status);
        assert.equal(await openScreen(page), '', 'the end screen is not open yet');
      });
      assert.equal(seen[0].status, status);
      assert.ok(seen.every((one) => one.status !== 'playing'), 'the ball never launches');
      const now = await saved(page);
      assert.deepEqual([now.best, now.run], [700, run]);
    }, { hub: true });
  }
}

// Browser Back can show the page exactly as it was left, with focus on Games.
// The test browser doesn't keep pages, so these send the event it would send.
for (const [what, from, persisted, to] of [
  ['focus goes from Games to the main button', '#games', true, 'resume'],
  ['focus stays on another button', '#paused .mute', true, 'button mute'],
  ['focus stays on Games if the page was loaded again', '#games', false, 'games'],
]) {
  play(`after browser Back, ${what}`, COMPUTER, async (page) => {
    await page.keyboard.press('KeyP');
    await page.focus(from);
    await page.evaluate((kept) => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: kept })), persisted);
    assert.equal(await page.evaluate(() => document.activeElement.id || document.activeElement.className), to);
    if (to !== 'resume') return;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    assert.deepEqual([await openScreen(page), (await state(page)).paused], ['', false]);
  });
}

// These don't set `hub`, so opening it would fail them.
chromiumOnly('touching Games never launches the ball, and a drag that ends on it stays in the game', PHONE, async (page) => {
  const touch = await touchscreen(page);
  const { x, y, width, height } = await page.locator('#games').boundingBox();
  const middle = { x: x + width / 2, y: y + height / 2 };
  await touch('touchStart', [middle]);
  await touch('touchCancel', []);
  assert.equal((await state(page)).status, 'ready');

  await touch('touchStart', [{ x: 200, y: 300 }]);
  for (const part of [0.5, 1]) await touch('touchMove', [{ x: 200 + (middle.x - 200) * part, y: 300 + (middle.y - 300) * part }]);
  await touch('touchEnd', []);
  await page.waitForTimeout(300);
  assert.deepEqual([(await state(page)).status, await openScreen(page)], ['ready', '']);
  assert.ok((await state(page)).paddleX < 180, 'the drag moved the paddle');
});

play('a mouse drag that ends on Games stays in the game', COMPUTER, async (page) => {
  const { x, y, width, height } = await page.locator('#games').boundingBox();
  await page.mouse.move(960, 700);
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.deepEqual([(await state(page)).paused, await openScreen(page)], [false, '']);
});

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

play('hiding the page stops the sound on every screen, and the end screens let it finish', PHONE, async (page) => {
  await page.touchscreen.tap(200, 600);
  await breakLastBrick(page);
  await waitForScreen(page, 'cleared');
  assert.equal((await named(page, 'stop')).length, 0);
  await setHidden(page, true);
  assert.ok((await named(page, 'stop')).length > 0);
  assert.equal(await openScreen(page), 'cleared');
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

// --- The game's own art and sound ---

// Records what is really played and painted, with the frame it happened in.
// document.timeline.currentTime stays the same for the whole of a frame.
function record() {
  window.tones = []; // one for each oscillator: { frame, notes }, notes in Hz
  // The frame of each line and shape drawn straight onto the game's canvas. Only
  // effects draw lines there, and only the ball's tail draws shapes.
  window.strokes = [];
  window.fills = [];
  const frame = () => document.timeline.currentTime;

  const notes = new WeakMap();
  const { setValueAtTime } = AudioParam.prototype;
  AudioParam.prototype.setValueAtTime = function set(value, time) {
    notes.set(this, [...(notes.get(this) ?? []), value]);
    return setValueAtTime.call(this, value, time);
  };
  const { start } = AudioScheduledSourceNode.prototype;
  AudioScheduledSourceNode.prototype.start = function play(...when) {
    window.tones.push({ frame: frame(), notes: notes.get(this.frequency) });
    return start.apply(this, when);
  };
  const { connect } = AudioNode.prototype;
  AudioNode.prototype.connect = function join(to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      window.audio = this.context;
      window.meter = this.context.createAnalyser(); // hears exactly what the speaker gets
      window.meter.fftSize = 32768; // about 0.7 seconds
      connect.call(this, window.meter);
    }
    return connect.call(this, to, ...rest);
  };
  for (const [name, list] of [['stroke', window.strokes], ['fill', window.fills]]) {
    const paint = CanvasRenderingContext2D.prototype[name];
    CanvasRenderingContext2D.prototype[name] = function draw(...shape) {
      if (this.canvas.isConnected) list.push(frame());
      return paint.apply(this, shape);
    };
  }
}

// Opens the real game with the recorder on, at the level given (from 0), with
// the ball launched.
function playReal(name, options, level, run) {
  visit(name, options, async (page) => {
    await page.addInitScript(record);
    if (level) await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [KEY, { run: { level, score: 0, lives: 3 } }]);
    await page.reload();
    await waitForScreen(page, 'start');
    assert.equal(await page.evaluate(() => window.audio), undefined, 'no sound is set up before a tap');
    await page.tap(level ? '#continue' : '#new-game');
    await page.waitForFunction(() => window.audio?.state === 'running');
    await run(page);
  });
}

const launch = (page) => page.touchscreen.tap(200, 600);

// Sounds are stacks of tones: the lowest, and others at 3, 5 or 7 times its
// pitch. Returns the notes of each stack's lowest.
const heard = (page) => page.evaluate(() => {
  const isOver = (high, low) => high.frame === low.frame && high.notes.length === low.notes.length
    && [3, 5, 7].some((times) => high.notes.every((note, i) => Math.abs(note / low.notes[i] - times) < 1e-6));
  return window.tones.filter((tone) => !window.tones.some((other) => isOver(tone, other))).map((tone) => tone.notes);
});

// Moves the ball, waits for a sound, and returns the notes of all that played.
async function hear(page, ball) {
  await page.evaluate((values) => {
    window.tones.length = 0;
    window.strokes.length = 0;
    Object.assign(window.brickBreaker.ball, values);
  }, ball);
  await page.waitForFunction(() => window.tones.length);
  await page.waitForTimeout(60);
  return heard(page);
}

// Where to put the ball to hit a brick of the bottom row from below.
const under = (page, column) => page.evaluate((wanted) => {
  const { bricks } = window.brickBreaker;
  const brick = bricks.findLast((one) => one.column === wanted);
  return { x: brick.x + brick.width / 2, y: brick.y + brick.height + 20, vx: 0, vy: -300 };
}, column);
const overPaddle = { x: 180, y: 415, vx: 0, vy: 300 };

playReal('six different sounds: paddle, wall, brick, lost ball, level cleared and game over', PHONE, 0, async (page) => {
  await launch(page);
  const [paddle] = await hear(page, overPaddle);
  const [wall] = await hear(page, { x: 20, y: 350, vx: -300, vy: 0 });
  const [brick] = await hear(page, await under(page, 0));
  const lost = await hear(page, { x: 20, y: 535, vx: 0, vy: 300 });
  assert.equal(lost.length, 1);
  await launch(page);
  await page.evaluate(() => { window.tones.length = 0; });
  await breakLastBrick(page);
  await waitForScreen(page, 'cleared');
  const cleared = await heard(page);
  assert.equal(cleared.length, 2, 'the last brick, then level cleared');
  await page.tap('#next-level');
  await page.evaluate(() => { window.brickBreaker.lives = 1; });
  await launch(page);
  const gameover = await hear(page, { x: 20, y: 535, vx: 0, vy: 300 });
  assert.equal(gameover.length, 1, 'losing the last life plays only game over');
  const six = [paddle, wall, brick, lost[0], cleared[1], gameover[0]].map((notes) => notes.join());
  assert.equal(new Set(six).size, 6, six.join(' | '));
});

const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1, `${message ?? 'pitch'}: ${actual}, not ${expected}`);

playReal('the pitch rises with each brick in a row and starts again at the paddle', PHONE, 0, async (page) => {
  await launch(page);
  const pitches = [];
  for (const column of [0, 1, 2, 3, 4]) pitches.push((await hear(page, await under(page, column)))[0][0]);
  [440, 554.37, 659.26, 739.99, 830.61].forEach((hz, i) => near(pitches[i], hz, `brick ${i + 1}`)); // A, C#, E, F#, G#
  await hear(page, overPaddle);
  near((await hear(page, await under(page, 5)))[0][0], 440, 'after the paddle');
});

playReal('a crack plays the brick sound at the pitch already reached', PHONE, 2, async (page) => {
  await launch(page);
  await hear(page, await under(page, 2));
  const [second] = await hear(page, await under(page, 4));
  assert.deepEqual(await hear(page, await under(page, 0)), [second], 'the crack');
  near((await hear(page, await under(page, 0)))[0][0], 659.26, 'the break');
});

playReal('there is no music', PHONE, 0, async (page) => {
  await page.waitForTimeout(1500);
  assert.deepEqual(await heard(page), []);
});

playReal('a break or crack is drawn in the same frame as its sound', PHONE, 2, async (page) => {
  await launch(page);
  for (const [column, type] of [[0, 'crack'], [0, 'break'], [2, 'break']]) {
    await hear(page, await under(page, column));
    const [sounded, drawn] = await page.evaluate(() => [window.tones[0].frame, window.strokes[0]]);
    assert.ok(drawn > 0 && drawn === sounded, `${type}: sound in frame ${sounded}, effect in frame ${drawn}`);
    await page.waitForTimeout(600); // the effect ends
  }
});

playReal('pausing in the middle of an effect freezes it, even after leaving and returning, and Resume finishes it', PHONE, 2, async (page) => {
  await launch(page);
  const look = () => page.evaluate(() => {
    const { ball, paddle } = window.brickBreaker;
    return { ball: { ...ball }, paddle: { ...paddle }, strokes: window.strokes.length, picture: document.querySelector('canvas').toDataURL() };
  });
  await page.evaluate((ball) => {
    window.strokes.length = 0;
    Object.assign(window.brickBreaker.ball, ball);
  }, await under(page, 2));
  // Pauses a few frames into the break, which lasts half a second.
  await page.evaluate(() => new Promise((done) => {
    let frames = 0;
    requestAnimationFrame(function watch() {
      if (window.strokes.length) frames += 1;
      if (frames < 4) requestAnimationFrame(watch);
      else {
        document.querySelector('#pause').click();
        done();
      }
    });
  }));
  await nextFrame(page);
  const frozen = await look();
  assert.ok(frozen.strokes > 0, 'an effect is showing');
  await setHidden(page, true);
  await setHidden(page, false);
  await page.waitForTimeout(800); // longer than the whole effect
  const { picture, ...rest } = await look();
  const { picture: frozenPicture, ...frozenRest } = frozen;
  assert.deepEqual(rest, frozenRest);
  assert.ok(picture === frozenPicture, 'the picture changed while paused');
  assert.equal(await openScreen(page), 'paused');
  await page.tap('#resume');
  await nextFrame(page);
  assert.ok((await look()).strokes > frozen.strokes, 'the effect carries on');
  // Out of the way, so losing the ball doesn't start another effect.
  await page.evaluate(() => Object.assign(window.brickBreaker.ball, { x: 20, y: 350, vx: 0, vy: -1 }));
  await page.waitForTimeout(700);
  const { strokes } = await look();
  await nextFrame(page);
  assert.equal((await look()).strokes, strokes, 'and then ends');
});

visit('only code is loaded: no image, font or audio files', PHONE, async (page) => {
  const files = await page.evaluate(() => performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => !name.startsWith('data:')));
  for (const name of ['art/art.js', 'art/art.css', 'audio/audio.js']) assert.ok(files.some((file) => file.endsWith(name)), name);
  assert.deepEqual(files.filter((file) => !/\.(js|css)$/.test(file)), []);
});

playReal('mute silences everything, and volume changes how loud it all is', PHONE, 0, async (page) => {
  await launch(page);
  // The loudest moment of a paddle bounce, as sent to the speaker.
  const loudness = async () => {
    await page.waitForTimeout(900); // the meter forgets what came before
    await page.tap('#resume');
    await page.evaluate((ball) => Object.assign(window.brickBreaker.ball, ball), overPaddle);
    await page.waitForFunction(() => window.brickBreaker.ball.vy < 0);
    await page.waitForTimeout(150);
    const peak = await page.evaluate(() => {
      const wave = new Float32Array(window.meter.fftSize);
      window.meter.getFloatTimeDomainData(wave);
      return wave.reduce((most, one) => Math.max(most, Math.abs(one)), 0);
    });
    await page.tap('#pause');
    return peak;
  };
  await page.tap('#pause');
  const full = await loudness();
  assert.ok(full > 0.1, `full volume reaches ${full}`);
  await page.fill('#paused .volume input', '40');
  const lower = await loudness();
  assert.ok(Math.abs(lower / full - 0.4) < 0.05, `40% volume reaches ${lower} of ${full}`);
  await page.fill('#paused .volume input', '0');
  assert.equal(await loudness(), 0, 'volume 0');
  await page.fill('#paused .volume input', '100');
  await page.tap('#paused .mute');
  assert.equal(await loudness(), 0, 'muted');
  await page.tap('#paused .mute');
  assert.ok(await loudness() > 0.1, 'unmuted');
});

// The brightness, 0 to 255, of every pixel in a box given in field units.
const brightness = (page, box) => page.evaluate(({ x, y, width, height }) => {
  const canvas = document.querySelector('canvas');
  const scale = canvas.width / 360;
  const { data } = canvas.getContext('2d').getImageData(...[x, y, width, height].map((one) => Math.round(one * scale)));
  return Array.from({ length: data.length / 4 }, (_, i) => Math.round((data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3));
}, box);
const brickBox = (page, column) => page.evaluate((wanted) => {
  const { x, y, width, height } = window.brickBreaker.bricks.findLast((one) => one.column === wanted);
  return { x, y, width, height };
}, column);
// The share of pixels that are clearly lighter or darker.
const difference = (one, other) => one.filter((value, i) => Math.abs(value - other[i]) > 50).length / one.length;

playReal('the two brick types differ in shape, and a crack is plain to see', PHONE, 2, async (page) => {
  const box = await brickBox(page, 0);
  const whole = await brightness(page, box);
  const normal = await brightness(page, await brickBox(page, 2)); // same row, so the same color
  assert.ok(difference(whole, normal) > 0.1, `only ${difference(whole, normal)} differs between the types`);
  await launch(page);
  await hear(page, await under(page, 0));
  await page.waitForTimeout(500); // the effect ends
  assert.equal(await page.evaluate(() => window.brickBreaker.bricks.findLast((one) => one.column === 0).cracked), true);
  const cracked = await brightness(page, box);
  assert.ok(difference(whole, cracked) > 0.1, `only ${difference(whole, cracked)} changed`);
});

for (const [how, options, calm] of [
  ['with full motion, breaks flash and throw pieces', PHONE, false],
  ['reduced motion from the device removes flashes and flying pieces', { ...PHONE, reducedMotion: 'reduce' }, true],
  ['reduced motion from the button removes flashes and flying pieces', PHONE, true],
]) {
  playReal(how, options, 2, async (page) => {
    if (calm && !options.reducedMotion) {
      await page.tap('#pause');
      await page.tap('#paused .motion');
      await page.tap('#resume');
    }
    await launch(page);
    const box = await brickBox(page, 0);
    // Hits the same brick twice: a crack, then a break. The ball stays below it,
    // so anything that changes just above the brick is an effect.
    for (const type of ['crack', 'break']) {
      const ball = await under(page, 0);
      const result = await page.evaluate(({ values, x, y, width }) => new Promise((done) => {
        const game = window.brickBreaker;
        game.bricks.splice(0, game.bricks.length, ...game.bricks.filter((one) => one.row === 6)); // clears the space above
        const canvas = document.querySelector('canvas');
        const scale = canvas.width / 360;
        const above = () => canvas.getContext('2d').getImageData(...[x, y - 26, width, 12].map((one) => Math.round(one * scale))).data;
        let before;
        let most = 0;
        const began = performance.now();
        const look = () => {
          const now = above();
          before ??= now;
          for (let i = 0; i < now.length; i++) most = Math.max(most, Math.abs(now[i] - before[i]));
          if (performance.now() - began < 700) requestAnimationFrame(look);
          else done({ most, pieces: window.strokes.length, tail: window.fills.length });
        };
        requestAnimationFrame(() => requestAnimationFrame(() => {
          window.strokes.length = 0;
          window.fills.length = 0;
          Object.assign(game.ball, values);
          requestAnimationFrame(look);
        }));
      }), { values: ball, ...box });
      if (calm) assert.deepEqual(result, { most: 0, pieces: 0, tail: 0 }, type);
      else assert.ok(result.most > 10 && result.pieces > 0 && result.tail > 0, `${type}: ${JSON.stringify(result)}`);
      if ((await state(page)).status === 'ready') await launch(page);
    }
    const left = Math.max(...await brightness(page, box));
    assert.ok(left < 60, `the broken brick is gone, but something is ${left} bright`);
  });
}

const ring = (page) => page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);

visit('phones show no focus ring until a key is pressed', PHONE, async (page) => {
  const focused = () => page.evaluate(() => document.activeElement.id);
  assert.deepEqual([await focused(), await ring(page)], ['new-game', 'none']);
  await page.keyboard.press('Tab');
  assert.equal(await ring(page), 'solid');
  await page.tap('#new-game');
  await page.tap('#pause');
  assert.deepEqual([await focused(), await ring(page)], ['resume', 'none']);
});

visit('computers show the focus ring for the keyboard', COMPUTER, async (page) => {
  assert.equal(await ring(page), 'solid');
  await page.keyboard.press('Tab');
  assert.equal(await ring(page), 'solid');
});

// --- Layout ---

// The lowest contrast of any text on the page, measured from its pixels: each
// text's color against every pixel behind it, glow included.
async function lowestContrast(page) {
  const texts = await page.evaluate(() => {
    const open = [...document.querySelectorAll('.screen')].find((one) => !one.hidden);
    const roots = open ? [open, document.querySelector('#games')] : ['#bar', '#stage'].map((id) => document.querySelector(id));
    const found = [];
    for (const root of roots) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode;
        if (!node.data.trim() || !node.parentElement.checkVisibility()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const color = getComputedStyle(node.parentElement).color.match(/[\d.]+/g).map(Number);
        for (const { x, y, width, height } of range.getClientRects()) {
          if (width >= 1) found.push({ words: node.data, color, x, y, width, height }); // a line break has no width
        }
      }
    }
    return found;
  });
  const style = await page.addStyleTag({ content: '* { -webkit-text-fill-color: transparent !important; }' });
  const picture = (await page.screenshot()).toString('base64');
  await style.evaluate((element) => element.remove());
  return page.evaluate(async ([source, list]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    const scale = image.width / innerWidth;
    const light = ([r, g, b]) => {
      const [lr, lg, lb] = [r, g, b].map((one) => (one / 255 <= 0.04045 ? one / 255 / 12.92 : ((one / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    let lowest = { ratio: 21 };
    for (const { words, color, x, y, width, height } of list) {
      const { data } = pen.getImageData(...[x, y, width, height].map((one) => Math.round(one * scale)));
      const text = light(color);
      for (let i = 0; i < data.length; i += 4) {
        const back = light(data.subarray(i, i + 3));
        const ratio = (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
        if (ratio < lowest.ratio) lowest = { ratio, words };
      }
    }
    return { ...lowest, count: list.length };
  }, [picture, texts]);
}

async function checkContrast(page, where) {
  const { ratio, words, count } = await lowestContrast(page);
  assert.ok(count > 0, `${where}: no text found`);
  const { width, height } = page.viewportSize();
  console.log(`${width}x${height} ${where}: lowest contrast ${ratio.toFixed(1)} ("${words.split('\n')[0]}")`);
  assert.ok(ratio >= 4.5, `${where}: "${words}" has contrast ${ratio.toFixed(2)}`);
}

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

// The Games button: on one line, clear of the playfield and of the title, and
// where it was on the last screen. Also with a 10% wider label, for other fonts.
// `onSign` is for the one case where it may cover the corner of the title's sign,
// by up to 14px, but none of its letters.
async function checkGames(page, where, last, onSign = false) {
  const look = (wider) => page.evaluate((wide) => {
    const button = document.querySelector('#games');
    const words = document.createRange();
    words.selectNodeContents(button);
    if (wide) button.style.letterSpacing = `${parseFloat(getComputedStyle(button).letterSpacing) + (words.getBoundingClientRect().width * 0.1) / button.textContent.length}px`;
    const { left, top, right, bottom } = button.getBoundingClientRect();
    const lines = words.getClientRects().length;
    button.style.letterSpacing = '';
    const gap = (element, ring) => {
      const box = element.getBoundingClientRect();
      return Math.hypot(Math.max(0, box.left - ring - right, left - box.right - ring), Math.max(0, box.top - ring - bottom, top - box.bottom - ring));
    };
    const title = [...document.querySelectorAll('.screen h1')].find((one) => one.checkVisibility());
    // The top of the title's letters as drawn. The text's own box starts higher,
    // with empty space for accents.
    const lettersTop = () => {
      const line = document.createRange();
      line.selectNodeContents(title);
      const { fontWeight, fontSize, fontFamily } = getComputedStyle(title);
      const pen = document.createElement('canvas').getContext('2d');
      pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
      const { fontBoundingBoxAscent, actualBoundingBoxAscent } = pen.measureText(title.textContent);
      return line.getBoundingClientRect().top + fontBoundingBoxAscent - actualBoundingBoxAscent;
    };
    return {
      covered: title ? bottom - title.getBoundingClientRect().top : 0, // pixels of the sign, from its top
      toLetters: title ? lettersTop() - bottom : Infinity,
      place: [left, top, right, bottom],
      lines,
      fits: left >= 0 && top >= 0 && right <= innerWidth,
      sideways: innerWidth >= innerHeight && innerHeight <= 480,
      toStage: gap(document.querySelector('#stage'), 0),
      toTitle: title ? gap(title, 2) : Infinity, // its outer ring is 2px wide
    };
  }, wider);
  const usual = await look(false);
  for (const now of [usual, await look(true)]) {
    const [toStage, toTitle] = now.sideways ? [8, 8] : [1, 6]; // upright, 8px from the title without its ring
    const clear = onSign ? now.covered <= 14 && now.toLetters > 0 : now.toTitle >= toTitle - 0.1;
    const good = now.lines === 1 && now.fits && now.toStage >= toStage - 0.1 && clear;
    assert.ok(good, `Games, ${where}: ${JSON.stringify(now)}`);
  }
  if (last) assert.deepEqual(usual.place, last, `Games moved, ${where}`);
  return usual.place;
}

// The second row is close to iPhone screens with the browser's bars showing.
const SIZES = [
  [320, 568], [390, 664], [390, 844], [844, 390], [1920, 1080],
  [375, 553], [393, 659], [430, 739], [667, 331], [734, 343], [844, 340],
];
// The words differ between touch and a mouse, so both are measured.
const LAYOUTS = SIZES.flatMap(([width, height]) => [['touch', PHONE], ['mouse', COMPUTER]].map(([device, base]) => (
  { width, height, device, options: { ...base, viewport: { width, height } } })));
for (const { width, height, device, options } of LAYOUTS) {
  play(`everything fits during play at ${width}x${height} with ${device}`, options, async (page) => {
    await nextFrame(page);
    assert.equal(await page.textContent('#message'), device === 'mouse' ? 'Click or press Space' : 'Tap to launch');
    const { count, problems } = await measure(page, '#games, #level, #pause, #score, #lives, #message');
    assert.deepEqual([count, problems], [6, []]);
    await checkGames(page, 'during play');
    await checkContrast(page, 'during play');
    const { stage, score, message, games, pause, level } = await page.evaluate(() => Object.fromEntries(
      ['stage', 'score', 'message', 'games', 'pause', 'level'].map((id) => [id, document.querySelector(`#${id}`).getBoundingClientRect().toJSON()]),
    ));
    const scale = stage.width / 360;
    const slack = 0.51;
    assert.ok(stage.left >= -slack && stage.top >= -slack && stage.right <= width + slack && stage.bottom <= height + slack, JSON.stringify(stage));
    assert.ok(Math.abs(stage.height / stage.width - 1.5) < 0.01);
    for (const box of [games, pause, level]) {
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

  visit(`all five screens fit at ${width}x${height} with ${device}`, options, async (page, open) => {
    const seen = [];
    let place;
    const check = async (id) => {
      // The computer's instructions take a line more here, which leaves too little
      // room below the Games button. Accepted for this one case (ticket #16).
      const onSign = device === 'mouse' && width === 320 && height === 568 && id === 'start';
      await waitForScreen(page, id);
      const { count, problems } = await measure(page, ['#games', ...['h1', 'p', 'button', '.volume span', 'input'].map((part) => `#${id} ${part}`)].join());
      assert.deepEqual(problems, onSign ? ['games overlaps H1'] : [], id);
      place = await checkGames(page, id, place, onSign);
      await checkContrast(page, id);
      seen.push([id, count]);
    };
    // The fullest start screen has a game to continue.
    await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [KEY, { best: 99990, run: { level: 1, score: 12340, lives: 3 } }]);
    await page.close();
    page = await open();
    assert.match(await page.textContent('#start .how-to'), device === 'mouse' ? /^Move with the mouse/ : /^Drag anywhere/);
    await check('start');
    // Checks that each control can be pressed, with nothing over it, but doesn't press it.
    for (const control of ['#games', '#continue', '#new-game', '#start .mute', '#start .motion', '#start .volume input']) {
      await page.click(control, { trial: true, timeout: 3000 });
    }
    const choose = (selector) => press(page, selector, options);
    await choose('#continue');
    await checkGames(page, 'during play', place);
    const launch = () => (device === 'mouse' ? page.mouse.click(width / 2, height * 0.8) : page.touchscreen.tap(width / 2, height * 0.8));
    await choose('#pause');
    await choose('#paused .mute'); // one option on, one off
    await check('paused');
    await choose('#resume');
    await launch();
    await breakLastBrick(page);
    await check('cleared');
    await choose('#next-level');
    await launch();
    await breakLastBrick(page);
    await check('win');
    await choose('#win .again');
    await page.evaluate(() => { window.brickBreaker.lives = 1; });
    await launch();
    await dropBall(page);
    await check('gameover');
    assert.deepEqual(seen, [['start', 10], ['paused', 7], ['cleared', 4], ['win', 4], ['gameover', 4]]);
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
