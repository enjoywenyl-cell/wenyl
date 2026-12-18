// Page d'accueil ouverte à l'installation : ce que fait Wenyl, épingler l'icône, et la popup à côté pour s'inscrire.
import { t } from './lib/format.js';
document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
