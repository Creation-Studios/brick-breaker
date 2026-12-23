// Touch, mouse and keyboard during play. While a screen is open the game isn't
// active, and nothing here moves the paddle or launches the ball.
const TAP_DISTANCE = 10; // pixels a thumb can wander and still count as a tap

export function listen(game, stage) {
  const touches = new Map(); // finger id -> { x, startX, startY, dragged, status }
  const heldKeys = new Set();
  let leader = null; // the finger that moves the paddle: the newest one down

  const onButton = (event) => event.target instanceof Element && event.target.closest('button, input');
  const unitsPerPixel = () => game.settings.field.width / stage.getBoundingClientRect().width;

  function followMouse(event) {
    game.movePaddleTo((event.clientX - stage.getBoundingClientRect().left) * unitsPerPixel());
  }

  addEventListener('pointerdown', (event) => {
    if (onButton(event) || !game.active) return;
    if (event.pointerType === 'mouse') {
      if (event.button !== 0) return;
      followMouse(event);
      game.press();
      return;
    }
    leader = event.pointerId;
    touches.set(leader, {
      x: event.clientX,
      startX: event.clientX,
      startY: event.clientY,
      dragged: false,
      status: game.status,
    });
  });

  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') {
      followMouse(event);
      return;
    }
    const touch = touches.get(event.pointerId);
    if (!touch) return;
    // The paddle travels farther than the thumb, so the thumb has less to do.
    const distance = (event.clientX - touch.x) * game.settings.paddle.touchGain;
    if (event.pointerId === leader) game.movePaddleBy(distance * unitsPerPixel());
    touch.x = event.clientX;
    if (Math.hypot(event.clientX - touch.startX, event.clientY - touch.startY) > TAP_DISTANCE) touch.dragged = true;
  });

  function release(event) {
    const touch = touches.get(event.pointerId);
    if (!touch) return;
    touches.delete(event.pointerId);
    if (event.pointerId === leader) leader = [...touches.keys()].pop() ?? null;
    // Lifting a thumb that was already resting there when the ball was lost
    // isn't a tap.
    if (event.type === 'pointerup' && !touch.dragged && touch.status === game.status) game.press();
  }
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);

  addEventListener('keydown', (event) => {
    if (onButton(event) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      heldKeys.add(event.code);
      event.preventDefault();
    } else if (event.code === 'Space') {
      if (!event.repeat) game.press();
      event.preventDefault();
    }
  });
  addEventListener('keyup', (event) => heldKeys.delete(event.code));
  addEventListener('blur', () => heldKeys.clear());

  // style.css turns off scrolling and zooming. These cover browsers, mainly
  // Safari on iPhone, that still scroll, zoom or open menus on some gestures.
  const block = (event) => {
    if (!onButton(event) && event.cancelable) event.preventDefault();
  };
  for (const type of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
    document.addEventListener(type, block, { passive: false });
  }

  return {
    // Call once per frame: moves the paddle for held arrow keys.
    moveWithKeys(seconds) {
      const direction = heldKeys.has('ArrowRight') - heldKeys.has('ArrowLeft');
      if (direction) game.movePaddleBy(direction * game.settings.paddle.keySpeed * seconds);
    },
    // Forgets every finger and key that is down. Call when a screen opens.
    letGo() {
      touches.clear();
      heldKeys.clear();
      leader = null;
    },
  };
}
