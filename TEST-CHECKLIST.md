# Test checklist: Brick Breaker

The tester owns this file. Do all of it after every change to the game, however small. Add an item for each new feature and each fixed bug. Never remove or weaken an item to make a test pass.

Numbers in brackets are the plan's checks for ticket #12. Where a step says "by script", move the ball or bricks from the browser console through `window.brickBreaker`. Everything else goes through real touches, clicks and keys.

Sizes: 320×568, 390×664, 390×844, 844×390 (phones) and 1920×1080 (computer).

## 1. Automated tests

- [ ] `node --test tests/game.test.js tests/browser.test.js`: every test passes and none is skipped [39]
- [ ] Every feature and fixed bug has a test. Report any path to an ending that has none [39]

## 2. Play it through

- [ ] Open the page, tap Start, tap again: the ball is moving [1, 2]
- [ ] Win all three levels with real play, once each by touch alone, mouse alone and keyboard alone [7, 31]
- [ ] Also win by touch at 320×568 and 844×390
- [ ] The levels are straight rows, a pyramid and a checkerboard [3]
- [ ] A normal brick breaks in one hit. A two-hit brick visibly cracks, then breaks [4]
- [ ] A new game has 3 lives and 0 points. Miss three balls for real: lives go 2, 1, 0, then Game over [5, 6]
- [ ] Play again after Game over and after You win: level 1, 3 lives, 0 points, all bricks back [6]
- [ ] Score is 10 for a normal brick and 20 for a two-hit brick. A full win from level 1 is 1010 [9]
- [ ] Start, Paused, Level cleared, Game over and You win each lead somewhere [8]

## 3. Thumb control

- [ ] `touchGain` in `data/settings.js` is 2, and editing it changes the control [11]
- [ ] Drags starting in corners, on the score, on the message and mid-screen all move the paddle. Touching down never moves it, and a drag never launches the ball. Try at all four phone sizes [10]
- [ ] 50 px of thumb moves the drawn paddle 100 px (within 1) in the next frame. A quick flick and a slow creep give the same ratio [11]
- [ ] At 390×664, from either wall, 160 px reaches the other wall and 150 px does not [11]
- [ ] Push on past a wall, then turn back: the paddle stays, then leaves the wall at once [11]
- [ ] A second finger takes over with no jump
- [ ] The mouse puts the paddle's middle at the pointer. Arrow keys move it 480 units a second [11]
- [ ] At 390×664 there are at least 80 px below the paddle [12]
- [ ] Pull down, pull up, double-tap and pinch during play: no scroll, zoom or refresh [13]

## 4. Ball

- [ ] A center hit goes straight up. Hits farther out go wider, up to 60 degrees [14]
- [ ] 10,000 launches at top speed: never through a brick, wall or paddle, and never 10 seconds with nothing happening [15, 16]
- [ ] 1,000 paddle sweeps in 0.1 seconds: the ball bounces whenever the paddle meets it [15]
- [ ] Same time to cross the field, within 2%, at 320×568, 390×844 and 1920×1080, and at 60 and 120 frames a second [17]
- [ ] Speed climbs from 300 to no more than 390 in each level, and starts at 300 again in the next [18]

## 5. Look

Take pictures of every screen and all three levels at the five sizes, and look at them.

- [ ] Everything matches the chosen Neon Sign sample: hollow glowing tubes, dark wall, same lettering [19]
- [ ] Nothing is cut off, overlaps or scrolls. Include the start screen with Continue showing [30]
- [ ] It also fits at 375×553, 393×659, 430×739, 667×331, 734×343 and 844×340, which are close to iPhone screens with the browser bars showing
- [ ] Text contrast is at least 4.5 to 1, text at least 16 px, buttons at least 44×44 px [32]
- [ ] Two-hit bricks have a second tube inside, so they differ by more than color [34]
- [ ] Full motion: a break flashes and throws pieces. Reduced motion: no flash, pieces or tail, and the brick still fades away [33]
- [ ] Reduced motion follows the device until the player changes it, then keeps the player's choice [33]

## 6. Sound

- [ ] No sound before the first tap. The Start tap turns it on [24]
- [ ] Paddle, wall, brick, lost ball, level cleared and game over all differ. Losing the last life plays only game over [21]
- [ ] In a whole real game, every hit has its sound, and every brick hit its effect, in the same frame [22]
- [ ] Pitch rises with each brick in a row and starts again at the paddle. No music while the ball waits [23]
- [ ] Mute silences all six sounds. Volume at 50% halves the level, and 0 is silent [24]
- [ ] If the phone stopped the sound while away, the Resume tap brings it back

## 7. Leaving and returning

- [ ] Pause freezes the ball, paddle and effects. Resume carries on from the same spot [25]
- [ ] Leave the page with the ball waiting, with it moving, and mid-drag. On return it is still paused, and stays so until Resume [26]
- [ ] Taps beside the buttons on the pause screen change nothing
- [ ] Leave in the half second after the last brick: Level cleared is there on return
- [ ] Refresh in level 2 and close in level 3: Continue starts that level with the score and lives held at its start [27]
- [ ] Best score, mute, volume and reduced motion survive closing and reopening [28]
- [ ] With saving blocked, and with only writing blocked, the game plays on with no error [29]
- [ ] Broken, out-of-range and older saves: the game opens and plays, and keeps what is usable
- [ ] The preview page's save (`brick-breaker-preview`) is left alone

## 8. Try to break it

- [ ] 25 fast taps all over the field, fast Pause and Resume, hammering Pause
- [ ] Tap wildly as a level ends: no level is skipped and no life is lost
- [ ] Double-tap Start
- [ ] Hold a thumb down through Pause and Resume: lifting and touching again brings control back
- [ ] Turn the phone mid-play and back: the game carries on and still fits
- [ ] Browser Back, then return: nothing is moving

## 9. Delivery

- [ ] No errors and no requests to other sites in any of the above [35]
- [ ] Only code is loaded: no image, font or audio files [20]
- [ ] It works from a `/brick-breaker/` address [36]
- [ ] A fourth level added only in `data/levels.js` plays after level 3, then You win [38]
- [ ] No samples, screenshots or working files in the folder, and `git status` is clean [40]
- [ ] No power-ups, extra levels, moving bricks, bosses, endless mode, leaderboards, accounts or music [41]
- [ ] After shipping only: the public link opens and level 1 plays without signing in [37]

## 10. Judge it as a player

- [ ] Is anything confusing, slow or unfair? Notes go to the approval packet and don't block the game

## Needs a person with an iPhone

Automated browsers can't answer these. List them as unchecked in every sign-off until someone has tried them.

- [ ] Is it little enough thumb movement, and can you still aim?
- [ ] How the sounds sound, and whether each lands with its hit. Silent mode may mute them
- [ ] Safari itself: scrolling, zooming and edge swipes
- [ ] Lock the phone or switch apps during play, then return: still paused

## Known and accepted

Not failures. Recheck that none has become worse.

- The ball moves at once after Resume.
- A thumb held through Pause and Resume must be lifted before it works again.
- New game replaces the saved level without asking. The best score stays.
- The pause screen has no restart button.
- On screens smaller than the five sizes, such as 320×454 and 568×232, the title, the volume slider or the score is partly cut off.
- The game freezes at the first sound on an iPhone older than iOS 15.4.
- With the game open in two tabs, the older tab can overwrite the newer best score and saved level.

## Runs

| Date | Version | Result |
|---|---|---|
| 23 Dec 2026 | `77e149c` | Pass, Chromium only. [37] waits for shipping |
