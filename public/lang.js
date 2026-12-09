// The game's words in every language of the kit (public/lang/<code>.js), over the kit's own (kit/lang/).
// Imported first by client.js: it puts the words into the page before it is shown.
import { initI18n } from './kit/i18n.js';
import en from './lang/en.js';
import de from './lang/de.js';
import es from './lang/es.js';
import fr from './lang/fr.js';
import it from './lang/it.js';
import ja from './lang/ja.js';
import ko from './lang/ko.js';
import nl from './lang/nl.js';
import pl from './lang/pl.js';
import pt from './lang/pt.js';
import ru from './lang/ru.js';
import tr from './lang/tr.js';
import zh from './lang/zh.js';

export const GAME_LANGS = { en, de, es, fr, it, ja, ko, nl, pl, pt, ru, tr, zh };
// Inside the hub (all the family's games on one address, the game under its own path) the language is the hub's:
// picked once there, it is the same in every game.
export const IN_HUB = new URL('..', location.href).pathname !== new URL('.', location.href).pathname;
initI18n({ app: IN_HUB ? 'hub' : 'paint', langs: GAME_LANGS });
