// Ball movement and bounces. Nothing here draws, plays sound or knows the rules.
//
// Walls and bricks only ever flip the ball's sideways or up-down direction, so
// the ball keeps the steepness it left the paddle with. That is what makes
// endless sideways loops impossible.

const RADIANS = Math.PI / 180;

export function buildBricks(level, { field, bricks }) {
  const columns = level.rows[0].length;
  const width = (field.width - bricks.gap * (columns + 1)) / columns;
  const list = [];
  level.rows.forEach((cells, row) => {
    if (cells.length !== columns) throw new Error(`Level row ${row + 1} has the wrong length`);
    [...cells].forEach((cell, column) => {
      if (cell === '.') return;
      if (cell !== '1' && cell !== '2') throw new Error(`Unknown brick "${cell}" in level row ${row + 1}`);
      list.push({
        row,
        column,
        tough: cell === '2',
        cracked: false,
        x: bricks.gap + column * (width + bricks.gap),
        y: bricks.top + row * (bricks.height + bricks.gap),
        width,
        height: bricks.height,
      });
    });
  });
  return list;
}

// Sends the ball upward, `degrees` from straight up. Positive is to the right.
export function aim(ball, degrees, speed) {
  ball.vx = Math.sin(degrees * RADIANS) * speed;
  ball.vy = -Math.cos(degrees * RADIANS) * speed;
}

export function setSpeed(ball, speed) {
  const scale = speed / Math.hypot(ball.vx, ball.vy);
  ball.vx *= scale;
  ball.vy *= scale;
}

function touches(ball, radius, box) {
  const dx = ball.x - Math.max(box.x, Math.min(ball.x, box.x + box.width));
  const dy = ball.y - Math.max(box.y, Math.min(ball.y, box.y + box.height));
  return dx * dx + dy * dy < radius * radius;
}

// How long ago the ball crossed into the box along one axis.
// Infinity if it is moving away from the box on that axis.
function timeInside(position, velocity, start, size, radius) {
  const fromCenter = position - (start + size / 2);
  if (fromCenter * velocity >= 0) return Infinity;
  return (size / 2 + radius - Math.abs(fromCenter)) / Math.abs(velocity);
}

function hitBrick(ball, radius, bricks) {
  let nearest = null;
  let nearestGap = Infinity;
  for (const brick of bricks) {
    if (!touches(ball, radius, brick)) continue;
    const gap = Math.abs(ball.x - (brick.x + brick.width / 2));
    if (gap < nearestGap) {
      nearest = brick;
      nearestGap = gap;
    }
  }
  if (!nearest) return null;

  const { x, y, width, height } = nearest;
  const sideways = timeInside(ball.x, ball.vx, x, width, radius);
  const upDown = timeInside(ball.y, ball.vy, y, height, radius);
  if (sideways === Infinity && upDown === Infinity) return null;

  // The side crossed most recently is the one that was hit. Moving the ball
  // back to that side keeps it from also catching the next brick along.
  if (sideways < upDown) {
    ball.x = ball.vx > 0 ? x - radius : x + width + radius;
    ball.vx = -ball.vx;
  } else {
    ball.y = ball.vy > 0 ? y - radius : y + height + radius;
    ball.vy = -ball.vy;
  }
  return nearest;
}

function hitWall(ball, radius, field) {
  let hit = false;
  if (ball.x < radius) {
    ball.x = 2 * radius - ball.x;
    ball.vx = Math.abs(ball.vx);
    hit = true;
  } else if (ball.x > field.width - radius) {
    ball.x = 2 * (field.width - radius) - ball.x;
    ball.vx = -Math.abs(ball.vx);
    hit = true;
  }
  if (ball.y < field.top + radius) {
    ball.y = 2 * (field.top + radius) - ball.y;
    ball.vy = Math.abs(ball.vy);
    hit = true;
  }
  return hit;
}

// Whether the paddle's end met the ball at any moment of the step while the
// ball's middle was level with the paddle. A fast paddle covers more ground in
// a step than the ball does, so looking only at the end of the step can miss it.
function metBeside(ball, before, radius, paddleX, paddleBefore, paddle) {
  const fall = ball.y - before.y;
  const bottom = paddle.y + paddle.height;
  if (fall <= 0 || ball.y < paddle.y || before.y > bottom) return false;
  const gapAt = (y) => {
    const part = Math.max(0, Math.min(1, (y - before.y) / fall));
    return before.x + (ball.x - before.x) * part - (paddleBefore + (paddleX - paddleBefore) * part);
  };
  const first = gapAt(paddle.y);
  const last = gapAt(bottom);
  return first * last < 0 || Math.min(Math.abs(first), Math.abs(last)) < paddle.width / 2 + radius;
}

// The ball is saved by any touch until its middle drops below the paddle.
function hitPaddle(ball, before, radius, paddleX, paddleBefore, paddle) {
  if (ball.vy <= 0) return false;
  const box = { x: paddleX - paddle.width / 2, y: paddle.y, width: paddle.width, height: paddle.height };
  const touching = ball.y <= paddle.y + paddle.height && touches(ball, radius, box);
  if (!touching && !metBeside(ball, before, radius, paddleX, paddleBefore, paddle)) return false;
  const offset = (ball.x - paddleX) / (paddle.width / 2 + radius);
  const degrees = Math.max(-1, Math.min(1, offset)) * paddle.maxBounceAngle;
  aim(ball, degrees, Math.hypot(ball.vx, ball.vy));
  return true;
}

// Moves the ball by one small step and returns what it hit: an object with
// `brick` (the brick, or null), `wall`, `paddle` and `lost`. The paddle slides
// from paddleBefore to paddleX during the step.
export function stepBall(ball, seconds, paddleX, bricks, { field, paddle, ball: { radius } }, paddleBefore = paddleX) {
  const before = { x: ball.x, y: ball.y };
  ball.x += ball.vx * seconds;
  ball.y += ball.vy * seconds;
  const wall = hitWall(ball, radius, field);
  const brick = hitBrick(ball, radius, bricks);
  return {
    wall,
    brick,
    paddle: hitPaddle(ball, before, radius, paddleX, paddleBefore, paddle),
    lost: ball.y - radius > field.height,
  };
}
