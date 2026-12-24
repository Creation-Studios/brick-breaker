// Every word the game shows. `touch` is used on phones and tablets, `computer`
// where there is a mouse.
export const TEXT = {
  score: (points) => `Score ${points}`,
  best: (points) => `Best ${points}`,
  lives: (count) => `Lives ${count}`,
  level: (number) => `Level ${number}`,
  pause: 'Pause',
  games: { label: '← Games', spoken: 'Back to games' }, // screen readers say `spoken`
  launch: { touch: 'Tap to launch', computer: 'Click or press Space' },

  start: {
    title: 'Brick Breaker',
    howTo: {
      touch: 'Drag anywhere to move the paddle.\nTap to launch the ball.',
      computer: 'Move with the mouse or arrow keys.\nClick or press Space to launch.\nPress P to pause.',
    },
    play: 'Start',
    newGame: 'New game', // instead of Start when there is a game to continue
    resume: (level) => `Continue level ${level}`,
  },
  paused: { title: 'Paused', resume: 'Resume' },
  cleared: { title: (level) => `Level ${level} cleared`, next: 'Next level' },
  gameover: { title: 'Game over', again: 'Play again' },
  win: { title: 'You win!', again: 'Play again' },

  options: { mute: 'Mute', volume: 'Volume', reducedMotion: 'Reduced motion' },
};
