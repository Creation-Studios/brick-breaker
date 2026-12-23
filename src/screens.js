// The five screens: start, paused, cleared, gameover and win. Their ids match
// the game's status names where the game has one.
const find = (selector) => document.querySelector(selector);

// actions: { begin(run), resume() }, what the buttons do. begin() is a new game.
export function createScreens(save, text, actions) {
  const sections = [...document.querySelectorAll('.screen')];
  const device = matchMedia('(hover: hover) and (pointer: fine)').matches ? 'computer' : 'touch';

  // Screens focus their main button, so Enter works. The ring around it is only
  // useful with a keyboard, so style.css hides it while this class is on.
  const setTouch = (value) => document.documentElement.classList.toggle('touch', value);
  setTouch(device === 'touch');
  addEventListener('pointerdown', (event) => setTouch(event.pointerType !== 'mouse'), true);
  addEventListener('keydown', () => setTouch(false), true);

  const words = {
    '#start h1': text.start.title,
    '#start .how-to': text.start.howTo[device],
    '#paused h1': text.paused.title,
    '#resume': text.paused.resume,
    '#next-level': text.cleared.next,
    '#gameover h1': text.gameover.title,
    '#gameover .again': text.gameover.again,
    '#win h1': text.win.title,
    '#win .again': text.win.again,
  };
  for (const [selector, word] of Object.entries(words)) find(selector).textContent = word;

  find('#continue').addEventListener('click', () => actions.begin(save.run));
  find('#new-game').addEventListener('click', () => actions.begin());
  find('#resume').addEventListener('click', () => actions.resume());
  find('#next-level').addEventListener('click', () => actions.begin(save.run));
  for (const button of document.querySelectorAll('.again')) button.addEventListener('click', () => actions.begin());

  // The parts that change from one showing to the next.
  function update(game) {
    find('#continue').hidden = !save.run;
    if (save.run) find('#continue').textContent = text.start.resume(save.run.level + 1);
    find('#new-game').textContent = save.run ? text.start.newGame : text.start.play;
    find('#start .best').textContent = text.best(save.best);
    find('#cleared h1').textContent = text.cleared.title(game.level + 1);
    for (const line of document.querySelectorAll('.result')) {
      line.textContent = `${text.score(game.score)}\n${text.best(save.best)}`;
    }
  }

  return {
    device,
    get open() {
      return sections.some((section) => !section.hidden);
    },
    show(id, game) {
      update(game);
      for (const section of sections) section.hidden = section.id !== id;
      find(`#${id} button:not([hidden])`).focus({ preventScroll: true });
    },
    close() {
      // Gives the arrow keys and Space back to the game.
      document.activeElement?.blur();
      for (const section of sections) section.hidden = true;
    },
  };
}
