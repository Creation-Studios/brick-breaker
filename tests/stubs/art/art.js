// Stands in for art/art.js in the browser tests: plain shapes, and a record of
// every call in window.calls.
const calls = (window.calls ??= { frame: 0, log: [] });
const record = (name, details) => calls.log.push({ name, frame: calls.frame, ...details });

export const onEvent = (event) => record('art', { event: { ...event } });
export const setReducedMotion = (value) => record('setReducedMotion', { value });
export const reset = () => record('reset');

export function draw(context, game, seconds) {
  calls.frame += 1; // a frame's events come just before its drawing
  calls.seconds = (calls.seconds ?? 0) + seconds;
  const { field } = game.settings;
  context.clearRect(0, 0, field.width, field.height);

  context.fillStyle = '#1b2130';
  context.fillRect(0, field.top, field.width, field.height - field.top);

  for (const { x, y, width, height, tough, cracked } of game.bricks) {
    context.fillStyle = '#c9743d';
    context.fillRect(x, y, width, height);
    if (tough) {
      context.strokeStyle = '#ffffff';
      context.lineWidth = cracked ? 1 : 4;
      context.strokeRect(x + 2, y + 2, width - 4, height - 4);
    }
  }

  context.fillStyle = '#d5dbe6';
  const { paddle } = game;
  context.fillRect(paddle.x - paddle.width / 2, paddle.y, paddle.width, paddle.height);

  const ball = game.drawnBall();
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
  context.fill();
}
