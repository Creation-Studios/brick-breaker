// Each string is one row of bricks, top to bottom: 1 is a brick, 2 is a brick
// that takes two hits, . is a gap. Bricks stretch to fill the width, so every
// row in a level needs the same length. To add a level, add it to this list.
export const LEVELS = [
  {
    rows: [
      '1111111',
      '1111111',
      '1111111',
      '1111111',
      '1111111',
    ],
  },
  // A pyramid
  {
    rows: [
      '....2....',
      '...121...',
      '..11111..',
      '.1211121.',
      '111111111',
    ],
  },
  // A checkerboard
  {
    rows: [
      '2.1.1.2',
      '.1.2.1.',
      '1.2.2.1',
      '.2.1.2.',
      '1.2.2.1',
      '.1.2.1.',
      '2.1.1.2',
    ],
  },
];
