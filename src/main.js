import * as art from '../art/art.js';
import { createSound } from '../audio/audio.js';
import { LEVELS } from '../data/levels.js';
import { SETTINGS } from '../data/settings.js';
import { TEXT } from '../data/text.js';
import { startGame } from './app.js';

// On window so the automated tests can read the game's state.
window.brickBreaker = startGame({ levels: LEVELS, settings: SETTINGS, text: TEXT, art, sound: createSound() });
