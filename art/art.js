// Neon Sign: every shape is a bent glass tube, hollow inside.
//
//   Normal brick       one tube
//   Two-hit brick      a tube inside a tube
//   Cracked            the same two tubes, snapped into three crooked shards
//
// All distances are in field units. Glows are painted once into small pictures
// and reused, because live blur can slow a phone down. Effects are timed only by
// the seconds passed to draw(), so they freeze whenever the game does.

const PAGE = '#08070f';
const TUBES = ['#ff4fa3', '#ff9b3d', '#f7e04b', '#3dff9e', '#38dcff']; // one per row, then repeats
const CORE = '#fff6ee';
const PALE = '#d9d2ff';
const VIOLET = '#8c7bff';

const LONGEST_FRAME = 0.1; // after a stall, effects slow down instead of jumping ahead
const TRAIL_SECONDS = 0.14;

// How long each effect lasts, in seconds. `calm` is its reduced motion version.
const LENGTHS = {
  break: { full: 0.5, calm: 0.22 },
  crack: { full: 0.35, calm: 0.22 },
  lost: { full: 0.6, calm: 0.6 },
};

// ---- What the game calls ----

let effects = [];
let trail = []; // where the ball was, newest first

// Follows the device setting until the player chooses.
const device = matchMedia('(prefers-reduced-motion: reduce)');
let chosen = null;
const isCalm = () => chosen ?? device.matches;

// true, false, or null to follow the device setting.
export function setReducedMotion(value) {
  chosen = value;
}

export function reset() {
  effects = [];
  trail = [];
}

// Call before draw() in the same frame, and the effect starts in that frame.
export function onEvent(event, game) {
  const { type, brick } = event;
  if (type === 'crack') {
    // The game changes its own brick, so keep it as it looked before the hit.
    start('crack', { brick, before: { ...brick, cracked: false }, pieces: crackPieces(brick, event) });
  } else if (type === 'brick') {
    effects = effects.filter((effect) => effect.brick !== brick);
    start('break', { brick, pieces: breakPieces(brick) });
  } else if (type === 'lost') {
    start('lost', { x: event.x ?? game.drawnBall().x });
  }
}

export function draw(context, game, seconds) {
  const { field } = game.settings;
  const passed = game.status === 'paused' ? 0 : Math.min(seconds, LONGEST_FRAME);

  usePicturesFor(context);
  stamp(context, 'room', 0, 0, field.width, field.height, 0, (pen) => paintRoom(pen, field));
  effects = effects.filter((effect) => effect.age < lengthOf(effect));
  // Fading bricks are drawn with the effects.
  const fading = isCalm() ?effects.filter((effect) => effect.kind === 'crack').map((effect) => effect.brick) : [];
  for (const brick of game.bricks) if (!fading.includes(brick)) drawBrick(context, brick);
  drawEffects(context, field, passed);
  drawPaddle(context, game.paddle);

  const ball = game.drawnBall();
  followBall(ball, game.status, passed);
  drawTrail(context, ball.radius);
  drawBall(context, ball);
}

// ---- Pictures, painted once and reused ----

const pictures = new Map();
let scale = 0;

// Sharp at every screen size: a new canvas scale means new pictures.
function usePicturesFor(context) {
  const now = context.getTransform().a;
  if (now !== scale) pictures.clear();
  scale = now;
}

// paint(pen, glow) draws in field units with 0,0 at the picture's top left.
// glow(size, color) lights whatever is drawn next. `pad` is room for the glow.
function stamp(context, name, x, y, width, height, pad, paint) {
  let picture = pictures.get(name);
  if (!picture) {
    picture = document.createElement('canvas');
    picture.width = Math.ceil((width + pad * 2) * scale);
    picture.height = Math.ceil((height + pad * 2) * scale);
    const pen = picture.getContext('2d');
    pen.scale(scale, scale);
    pen.translate(pad, pad);
    paint(pen, (size, color) => {
      pen.shadowBlur = size * scale;
      pen.shadowColor = color;
    });
    pictures.set(name, picture);
  }
  context.drawImage(picture, x - pad, y - pad, picture.width / scale, picture.height / scale);
}

// ---- Shapes ----

// Written out by hand, because older iPhones lack roundRect.
function roundBox(pen, x, y, width, height, radius) {
  pen.beginPath();
  pen.moveTo(x + radius, y);
  pen.arcTo(x + width, y, x + width, y + height, radius);
  pen.arcTo(x + width, y + height, x, y + height, radius);
  pen.arcTo(x, y + height, x, y, radius);
  pen.arcTo(x, y, x + width, y, radius);
  pen.closePath();
}

// A soft round light, clear at its edge. color is #rrggbbaa.
function light(pen, x, y, radius, color) {
  const fade = pen.createRadialGradient(x, y, 0, x, y, radius);
  fade.addColorStop(0, color);
  fade.addColorStop(1, `${color.slice(0, 7)}00`);
  pen.fillStyle = fade;
  pen.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function tube(pen, glow, color, x, y, width, height, radius, glowSize) {
  roundBox(pen, x, y, width, height, radius);
  pen.lineWidth = 3;
  pen.strokeStyle = color;
  glow(glowSize, color);
  pen.stroke();
  glow(0, 'transparent');
  pen.lineWidth = 1.1;
  pen.strokeStyle = CORE;
  pen.stroke();
}

// ---- The room ----

function paintRoom(pen, { width, height, top }) {
  pen.fillStyle = PAGE;
  pen.fillRect(0, 0, width, height);

  // Colored light falling on the wall behind the sign.
  pen.save();
  pen.beginPath();
  pen.rect(0, top, width, height - top);
  pen.clip();
  light(pen, 60, 130, 190, '#ff4fa322');
  light(pen, 310, 150, 190, '#38dcff20');
  light(pen, 180, 430, 105, '#8c7bff1c');
  // A dark board with small holes, as neon signs are mounted on.
  pen.fillStyle = '#ffffff12';
  for (let y = top + 14; y < height - 20; y += 16) {
    for (let x = 12; x < width; x += 16) pen.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
  }
  pen.restore();

  // The walls the ball bounces off. The bottom is open.
  const fade = pen.createLinearGradient(0, top, 0, height);
  fade.addColorStop(0, VIOLET);
  fade.addColorStop(0.75, `${VIOLET}66`);
  fade.addColorStop(1, `${VIOLET}00`);
  pen.strokeStyle = fade;
  pen.lineWidth = 1.5;
  pen.beginPath();
  pen.moveTo(0.75, height);
  pen.lineTo(0.75, top - 0.75);
  pen.lineTo(width - 0.75, top - 0.75);
  pen.lineTo(width - 0.75, height);
  pen.stroke();
}

// ---- Bricks, paddle and ball ----

const colorOf = (brick) => TUBES[brick.row % TUBES.length];

function drawBrick(context, brick) {
  const { x, y, width, height, tough, cracked } = brick;
  const color = colorOf(brick);
  const kind = cracked ? 'cracked' : tough ? 'tough' : 'normal';
  // Bricks are wider in levels with fewer columns, so the size is in the name.
  stamp(context, `${kind} ${color} ${width} ${height}`, x, y, width, height, 12, (pen, glow) => {
    if (kind === 'cracked') paintShards(pen, glow, color, width, height);
    else paintTubes(pen, glow, color, width, height, kind === 'tough');
  });
}

function paintTubes(pen, glow, color, width, height, tough) {
  roundBox(pen, 1.5, 1.5, width - 3, height - 3, 5);
  pen.fillStyle = `${color}1f`;
  pen.fill();
  tube(pen, glow, color, 1.5, 1.5, width - 3, height - 3, 5, 7);
  if (tough) tube(pen, glow, color, 6.5, 6.5, width - 13, height - 13, 2.4, 3);
}

// Two jagged cuts from top to bottom leave three shards, each knocked crooked.
function paintShards(pen, glow, color, width, height) {
  // Each point is x, y and half the width of the dark gap there. The gap closes
  // at the brick's edge, so it never cuts into the glow of the bricks around it.
  const cut = (top, high, low, bottom) => [
    [top * width, -12, 0], [top * width, -1, 0], [top * width, 1, 1.2],
    [high * width, 0.38 * height, 1.3], [low * width, 0.64 * height, 1.3],
    [bottom * width, height - 1, 1.2], [bottom * width, height + 1, 0], [bottom * width, height + 12, 0],
  ];
  const side = (x) => [[x, -12, 0], [x, height + 12, 0]];
  const cuts = [cut(0.36, 0.28, 0.38, 0.3), cut(0.68, 0.74, 0.64, 0.71)];
  const shards = [
    { left: side(-12), right: cuts[0], y: 0.5, turn: -0.045 },
    { left: cuts[0], right: cuts[1], y: -0.6, turn: 0.05 },
    { left: cuts[1], right: side(width + 12), y: 0.6, turn: 0.04 },
  ];
  for (const { left, right, y, turn } of shards) {
    pen.save();
    pen.translate(width / 2, height / 2 + y);
    pen.rotate(turn);
    pen.translate(-width / 2, -height / 2);
    pen.beginPath();
    for (const [px, py, gap] of left) pen.lineTo(px + gap, py);
    for (const [px, py, gap] of [...right].reverse()) pen.lineTo(px - gap, py);
    pen.closePath();
    pen.clip();
    paintTubes(pen, glow, color, width, height, true);
    pen.restore();
  }
}

function drawPaddle(context, { x, y, width, height }) {
  stamp(context, `paddle ${width} ${height}`, x - width / 2, y, width, height, 16, (pen, glow) => {
    roundBox(pen, 1.5, 1.5, width - 3, height - 3, 4.5);
    pen.fillStyle = '#b9adff';
    pen.fill();
    tube(pen, glow, PALE, 1.5, 1.5, width - 3, height - 3, 4.5, 9);
  });
}

function drawBall(context, { x, y, radius }) {
  stamp(context, `ball ${radius}`, x - radius, y - radius, radius * 2, radius * 2, 16, (pen, glow) => {
    pen.beginPath();
    pen.arc(radius, radius, radius, 0, Math.PI * 2);
    pen.fillStyle = '#ffffff';
    glow(11, '#ffffff');
    pen.fill();
    pen.fill();
  });
}

// ---- The ball's tail. None with reduced motion ----

// Timed, so it is the same length on 60 and 120 frame screens.
function followBall(ball, status, passed) {
  if (isCalm() || status === 'ready') {
    trail = [];
    return;
  }
  if (passed === 0) return; // frozen
  for (const spot of trail) spot.age += passed;
  trail = trail.filter((spot) => spot.age < TRAIL_SECONDS);
  if (status === 'playing') trail.unshift({ x: ball.x, y: ball.y, age: 0 });
}

function drawTrail(context, radius) {
  context.fillStyle = PALE;
  for (let i = 1; i < trail.length; i++) {
    const near = trail[i - 1];
    const far = trail[i];
    const long = Math.hypot(near.x - far.x, near.y - far.y);
    if (long === 0) continue;
    const acrossX = (near.y - far.y) / long;
    const acrossY = (far.x - near.x) / long;
    const nearHalf = radius * 0.75 * (1 - near.age / TRAIL_SECONDS);
    const farHalf = radius * 0.75 * (1 - far.age / TRAIL_SECONDS);
    context.globalAlpha = 0.6 * (1 - far.age / TRAIL_SECONDS);
    context.beginPath();
    context.moveTo(near.x + acrossX * nearHalf, near.y + acrossY * nearHalf);
    context.lineTo(far.x + acrossX * farHalf, far.y + acrossY * farHalf);
    context.lineTo(far.x - acrossX * farHalf, far.y - acrossY * farHalf);
    context.lineTo(near.x - acrossX * nearHalf, near.y - acrossY * nearHalf);
    context.fill();
  }
  context.globalAlpha = 1;
}

// ---- Effects ----

const between = (low, high) => low + Math.random() * (high - low);
const lengthOf = (effect) => LENGTHS[effect.kind][isCalm() ? 'calm' : 'full'];

function start(kind, details) {
  effects.push({ kind, age: 0, ...details });
}

function drawEffects(context, field, passed) {
  const calm = isCalm();
  for (const effect of effects) {
    const part = effect.age / lengthOf(effect); // from 0 to 1
    if (effect.kind === 'lost') drawLost(context, field, effect, part, calm);
    else if (calm) fadeBrick(context, effect, part);
    else if (effect.kind === 'crack') drawCrack(context, effect, part);
    else drawBreak(context, effect, part);
    context.globalAlpha = 1;
    effect.age += passed;
  }
}

// Reduced motion: the old brick fades away where it stands, and a cracked one
// fades in as it goes. It starts partly faded, so the hit shows at once.
function fadeBrick(context, { kind, brick, before }, part) {
  const old = 0.75 * (1 - part);
  context.globalAlpha = old;
  drawBrick(context, before ?? brick);
  if (kind !== 'crack') return;
  context.globalAlpha = 1 - old * old; // quicker in than out, so the brick doesn't dim halfway
  drawBrick(context, brick);
}

// The brick snaps into short lengths that spin away from its middle.
function breakPieces({ width, height, tough }) {
  const cut = width / 4;
  const parts = [];
  for (let i = 0; i < 4; i++) {
    for (const y of [1.5, height - 1.5]) parts.push({ x: cut * (i + 0.5), y, long: cut - 3, turn: 0 });
  }
  for (const x of [1.5, width - 1.5]) parts.push({ x, y: height / 2, long: height - 6, turn: Math.PI / 2 });
  if (tough) for (const x of [0.3, 0.7]) parts.push({ x: width * x, y: height / 2, long: cut, turn: 0 });
  return parts.map((part) => ({
    ...part,
    vx: (part.x - width / 2) * between(3, 6),
    vy: (part.y - height / 2) * between(5, 11) + between(-20, 20),
    spin: between(-9, 9),
  }));
}

// A few short chips, thrown from where the ball struck.
function crackPieces(brick, event) {
  const inside = (value, size) => Math.max(0, Math.min(size, value));
  const x = inside((event.x ?? brick.x + brick.width / 2) - brick.x, brick.width);
  const y = inside((event.y ?? brick.y + brick.height) - brick.y, brick.height);
  return Array.from({ length: 6 }, (_, i) => {
    const direction = ((i + between(0.1, 0.9)) / 6) * Math.PI * 2;
    const speed = between(50, 110);
    return {
      x, y, long: between(3, 6), turn: direction,
      vx: Math.cos(direction) * speed,
      vy: Math.sin(direction) * speed,
      spin: between(-9, 9),
    };
  });
}

function drawBreak(context, { brick, age, pieces }, part) {
  const color = colorOf(brick);
  const left = 1 - part;
  drawFlash(context, brick, color, 46, left * left);

  // An outline of light spreads from where the brick was.
  const grow = 26 * (1 - left ** 3);
  context.globalAlpha = left * 0.8;
  context.strokeStyle = color;
  context.lineWidth = 2.5 * left;
  roundBox(context, brick.x - grow, brick.y - grow, brick.width + grow * 2, brick.height + grow * 2, 5 + grow);
  context.stroke();

  drawPieces(context, brick, pieces, age, color, left);
}

// Smaller than a break: no spreading outline, because the brick is still there.
function drawCrack(context, { brick, age, pieces }, part) {
  const color = colorOf(brick);
  const left = 1 - part;
  drawFlash(context, brick, color, 30, left * left * 0.8);
  drawPieces(context, brick, pieces, age, color, left);
}

function drawFlash(context, brick, color, radius, strength) {
  const x = brick.x + brick.width / 2 - radius;
  const y = brick.y + brick.height / 2 - radius;
  context.globalAlpha = strength;
  stamp(context, `flash ${color} ${radius}`, x, y, radius * 2, radius * 2, 0, (pen) => light(pen, radius, radius, radius, `${color}b0`));
}

function drawPieces(context, brick, pieces, age, color, left) {
  context.lineCap = 'round';
  context.globalAlpha = Math.min(1, left * 1.8);
  for (const piece of pieces) {
    const x = brick.x + piece.x + piece.vx * age;
    const y = brick.y + piece.y + piece.vy * age + 160 * age * age;
    const turn = piece.turn + piece.spin * age;
    const dx = (Math.cos(turn) * piece.long) / 2;
    const dy = (Math.sin(turn) * piece.long) / 2;
    context.beginPath();
    context.moveTo(x - dx, y - dy);
    context.lineTo(x + dx, y + dy);
    for (const [thick, ink] of [[7, `${color}40`], [3, color], [1.1, CORE]]) {
      context.lineWidth = thick;
      context.strokeStyle = ink;
      context.stroke();
    }
  }
}

// A lost life: light spreads up from where the ball fell. With reduced motion it
// only brightens and dims in place.
function drawLost(context, { height }, { x }, part, calm) {
  const left = 1 - part;
  const radius = 70;
  context.globalAlpha = calm ? 0.45 * Math.sin((0.06 + 0.94 * part) * Math.PI) : left * left;
  stamp(context, 'lost', x - radius, height - radius, radius * 2, radius, 0, (pen) => light(pen, radius, radius, radius, `${VIOLET}c0`));
  if (calm) return;
  context.globalAlpha = left;
  context.strokeStyle = PALE;
  context.lineWidth = 2.5 * left;
  context.beginPath();
  context.arc(x, height, 8 + 60 * (1 - left ** 3), Math.PI, Math.PI * 2);
  context.stroke();
}
