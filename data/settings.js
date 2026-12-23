// Everything that sets how the game feels. Distances are in field units
// (the playfield is always 360 by 540), speeds in units per second.
export const SETTINGS = {
  field: {
    width: 360,
    height: 540,
    top: 48, // the ball bounces here; score and lives sit above it
  },
  paddle: {
    width: 72,
    height: 12,
    y: 440, // top edge; the space below is for the thumb
    touchGain: 2, // pixels the paddle moves for each pixel the thumb moves
    keySpeed: 480,
    maxBounceAngle: 60, // degrees from straight up, at the paddle's ends
  },
  ball: {
    radius: 6,
    startSpeed: 300, // at the start of every level
    maxSpeed: 390, // reached when one brick is left
    launchAngle: 20, // degrees from straight up, toward the roomier side
  },
  bricks: {
    top: 84,
    height: 18,
    gap: 4,
  },
  lives: 3,
  points: 10,
  toughPoints: 20, // for a two-hit brick, given when it breaks
  endDelay: 0.5, // seconds before a level's end screen, so the last hit is seen
};
