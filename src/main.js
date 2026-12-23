import { LEVELS } from '../data/levels.js';
import { SETTINGS } from '../data/settings.js';
import { startGame } from './app.js';

// On window so the automated tests can read the game's state.
window.brickBreaker = startGame({ level: LEVELS[0], settings: SETTINGS });
