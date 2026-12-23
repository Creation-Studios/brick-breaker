// Plain placeholder shapes. The canvas is already scaled, so everything here is
// in field units. Final art replaces this function and keeps the same arguments.
export function drawPlain(context, game) {
  const { field } = game.settings;
  context.clearRect(0, 0, field.width, field.height);

  context.fillStyle = '#1b2130';
  context.fillRect(0, field.top, field.width, field.height - field.top);

  context.fillStyle = '#c9743d';
  for (const { x, y, width, height } of game.bricks) context.fillRect(x, y, width, height);

  context.fillStyle = '#d5dbe6';
  const { paddle } = game;
  context.fillRect(paddle.x - paddle.width / 2, paddle.y, paddle.width, paddle.height);

  const ball = game.drawnBall();
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
  context.fill();
}
