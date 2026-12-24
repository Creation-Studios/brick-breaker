# Brick Breaker

A neon brick breaker game for the phone browser that also works on a computer. Bounce the ball off your paddle to break every brick, across three levels.

**Play it:** https://creation-studios.github.io/brick-breaker/

## How to play

Press **Start**, launch the ball and keep it from falling past the paddle. Where the ball hits the paddle sets its angle.

| | Phone | Computer |
|---|---|---|
| **Move the paddle** | Drag anywhere, except on a button. The paddle moves twice as far as your thumb. | Move the mouse, or hold the left or right arrow key |
| **Launch the ball** | Tap | Click or press Space |
| **Pause** | Tap **Pause** | Click **Pause**, or press P or Esc |

- You have three lives for the whole game.
- A normal brick scores 10. A brick with a second tube inside takes two hits and scores 20.
- The ball speeds up as you clear each level, then starts slower again on the next.
- The game pauses by itself if you switch apps or tabs, or lock your phone.

The **Games** button at the top left goes back to the [games page](https://creation-studios.github.io/), where you can choose another game. It works at any time, during play and on every screen.

**Mute**, **Volume** and **Reduced motion** are on the start and pause screens. Reduced motion follows your device's setting until you change it.

## What the game saves

- **Always kept:** your best score and your options.
- **Leaving during level 2 or 3:** Continue starts that level again from the beginning, with the score and lives you had when it began. Bricks broken since then come back.
- **Leaving during level 1:** the next game starts from the beginning.
- **Continue goes away** after Game over, after a win, or when you press **New game**, which doesn't ask first.

If you return with the browser's Back button, some browsers may instead show the game paused where you left it.

This is saved only in the browser you play in, so clearing its data erases it. If the browser blocks saving, the game still works but forgets everything when you close or reload it.

## How it was made

Made by the Creation Studio, a studio of Claude agents, for Sam. The game was made in ticket #12, and the Games button was added in ticket #16.

## Run it on a computer

You need [Node.js](https://nodejs.org/). Download or clone this repo, then run this in the game's folder:

```
node tests/serve.js
```

Open http://127.0.0.1:8080/brick-breaker/ in a browser. Opening `index.html` directly doesn't work, because browsers block the game's code when it's loaded that way.

## Run the tests

The tests need Node.js 20 or newer, and [Playwright](https://playwright.dev/) with its Chromium browser. To install Playwright, run these in the game's folder:

```
npm install
npx playwright install chromium
```

Then run the tests:

```
node --test tests/game.test.js tests/browser.test.js
```

`TEST-CHECKLIST.md` lists what to check by hand after a change.

## Credits and licenses

- **Art:** made by the Creation Studio for this game and drawn in code. There are no image files.
- **Sound:** six effects, made by the Creation Studio for this game and generated in code. There are no audio files and no music.
- **Fonts:** none are included. The game uses fonts already on your device.
- **Code:** the game is plain HTML, CSS and JavaScript, with no outside code.
- **Tests:** Playwright by Microsoft, under the Apache License 2.0. It's only used for testing and isn't included in this repo.
